/**
 * Turns figures into floor positions. The man's body path is integrated from
 * the step chart; the lady's body is placed relative to the man by the
 * couple's position (closed, promenade, ...); each dancer's stepping foot lands
 * near that dancer's body at the end of the step.
 */
import { getFigure } from '../data/figures';
import type { Direction, Eighths, Figure, FigureId, Foot, Position, Step } from '../model/types';
import { add, dir, EIGHTH, len, local, scale, sub, type Body, type Vec2 } from './geometry';

/** Half the distance between the feet when they are closed: the shoes touch. */
export const FOOT_HALF_WIDTH = 0.05;
/** How far a closing foot may stop short of its partner foot to stay under the body. */
const CLOSE_DRIFT = 0.05;
/** Extra drift per eighth of turn beyond the first, for heel turns. */
const HEEL_TURN_DRIFT = 0.08;

/** Lady's body relative to the man's: metres forward, metres left, facing offset in radians. */
export interface CoupleTemplate {
  fwd: number;
  left: number;
  facing: number;
}

export const TEMPLATES: Record<Position, CoupleTemplate> = {
  closed: { fwd: 0.32, left: -0.21, facing: Math.PI },
  outside: { fwd: 0.3, left: -0.3, facing: Math.PI },
  promenade: { fwd: 0.16, left: -0.36, facing: (70 * Math.PI) / 180 },
  wing: { fwd: 0.24, left: 0.28, facing: (210 * Math.PI) / 180 },
};

export function ladyBody(man: Body, t: CoupleTemplate): Body {
  return { pos: local(man, t.fwd, t.left), heading: man.heading + t.facing };
}

/** Direction of travel relative to the body, in eighths, or null for no travel. */
export function resolveDirection(d: Direction, foot: Foot): Eighths | null {
  const s = foot === 'L' ? 1 : -1;
  if (typeof d === 'number') return d;
  switch (d) {
    case 'fwd':
      return 0;
    case 'back':
      return 4;
    case 'side':
      return 2 * s;
    case 'sideFwd':
      return 1.6 * s;
    case 'sideBack':
      return 2.4 * s;
    case 'diagFwd':
      return 1 * s;
    case 'diagBack':
      return 3 * s;
    case 'crossBehind':
      return -3 * s;
    case 'crossFront':
      return -1 * s;
    case 'close':
      return null;
  }
}

/** Sideways offset of a foot from the body centre once it has landed. */
function footOffset(foot: Foot, d: Direction): number {
  const side = foot === 'L' ? 1 : -1;
  // A crossing foot lands just across the centre line.
  if (d === 'crossBehind' || d === 'crossFront') return -side * 0.03;
  return side * FOOT_HALF_WIDTH;
}

export function ladyFootOf(step: Step): Foot {
  return step.lady.startsWith('LF') ? 'L' : step.lady.startsWith('RF') ? 'R' : step.foot === 'L' ? 'R' : 'L';
}

/** Fraction of the way from the man to the lady that a couple turns around. */
const PIVOT = 0.5;

/**
 * The man's body at the end of a step. The couple turns around a point
 * between the partners, then the man travels as the chart says, bent by `veer`
 * radians to keep the couple in its lane. The veer leaves the facing alone.
 */
export function advanceMan(body: Body, step: Step, position: Position, extraTurn = 0, veer = 0): Body {
  const turn = (step.turn + extraTurn) * EIGHTH;
  const t = TEMPLATES[position];
  const pivot = local(body, t.fwd * PIVOT, t.left * PIVOT);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const rx = body.pos.x - pivot.x;
  const ry = body.pos.y - pivot.y;
  let pos = { x: pivot.x + rx * c - ry * s, y: pivot.y + rx * s + ry * c };
  const travel = resolveDirection(step.dir, step.foot);
  if (travel !== null && step.weight) {
    const mid = body.heading + turn / 2 + veer;
    pos = add(pos, scale(dir(mid + travel * EIGHTH), step.length));
  }
  return { pos, heading: body.heading + turn };
}

/** The man's body after each step of a figure, starting from `body` in the position the last figure left. */
export function manPath(figure: Figure, body: Body, adjust: Eighths = 0, position: Position = figure.start.position, veer = 0): Body[] {
  const out: Body[] = [];
  let b = body;
  figure.steps.forEach((s, i) => {
    b = advanceMan(b, s, position, i === 0 ? adjust : 0, veer);
    position = s.position;
    out.push(b);
  });
  return out;
}

export interface DancerStep {
  foot: Foot;
  /** Initial roll on a travelling drive. Other steps keep their charted rise. */
  contact: 'heel' | 'toe' | 'neutral';
  weight: boolean;
  /** The dancer stands still: the foot stays where it is. */
  hold: boolean;
  /** The foot finishes beside the other one. */
  closing: boolean;
  footFrom: Vec2;
  footTo: Vec2;
  /** Facing of the foot once placed. */
  footHeading: number;
  bodyFrom: Body;
  bodyTo: Body;
  /** Both feet before this step. */
  before: Feet;
}

export interface StepEvent {
  entryIndex: number;
  stepIndex: number;
  figureId: FigureId;
  step: Step;
  /** Start and end in beats from the start of the routine. */
  t0: number;
  t1: number;
  man: DancerStep;
  lady: DancerStep;
  positionFrom: Position;
  positionTo: Position;
  riseFrom: number;
  swayFrom: number;
  swayTo: number;
}

export interface Feet {
  L: Vec2;
  R: Vec2;
  headingL: number;
  headingR: number;
}

export interface Timeline {
  events: StepEvent[];
  beats: number;
  startMan: Body;
  startPosition: Position;
}

export interface TimelineEntry {
  figureId: FigureId;
  adjust: Eighths;
  /** Radians the travel bends to the left of the chart, with the facing unchanged. */
  veer?: number;
}

function feetUnder(body: Body): Feet {
  return {
    L: local(body, 0, FOOT_HALF_WIDTH),
    R: local(body, 0, -FOOT_HALF_WIDTH),
    headingL: body.heading,
    headingR: body.heading,
  };
}

const swayValue = (s: Step['sway']): number => (s === 'L' ? 1 : s === 'R' ? -1 : 0);

export function buildTimeline(entries: readonly TimelineEntry[], startMan: Body): Timeline {
  const events: StepEvent[] = [];
  let man = startMan;
  let position: Position = entries.length ? getFigure(entries[0]!.figureId).start.position : 'closed';
  let lady = ladyBody(man, TEMPLATES[position]);
  const manFeet = feetUnder(man);
  const ladyFeet = feetUnder(lady);
  let t = 0;
  let rise = 0;
  let sway = 0;

  entries.forEach((entry, entryIndex) => {
    const figure = getFigure(entry.figureId);
    figure.steps.forEach((step, stepIndex) => {
      const manTo = advanceMan(man, step, position, stepIndex === 0 ? entry.adjust : 0, entry.veer);
      const ladyTo = ladyBody(manTo, TEMPLATES[step.position]);
      const ladyStep: Step = { ...step, foot: ladyFootOf(step), weight: !step.lady.includes('without weight'), manHolds: false };
      // Place the supporting foot for a close in the final stance. Otherwise
      // the last portion of turn leaves the feet spread apart on count 3.
      const next = figure.steps[stepIndex + 1];
      const close = next?.dir === 'close' && next.foot !== step.foot && Math.abs(next.turn) <= 1
        ? advanceMan(manTo, next, step.position, 0, entry.veer)
        : undefined;
      const ladyClose = close && next && ladyFootOf(next) !== ladyStep.foot && next.lady.includes('closes')
        ? ladyBody(close, TEMPLATES[next.position])
        : undefined;
      const ev: StepEvent = {
        entryIndex,
        stepIndex,
        figureId: figure.id,
        step,
        t0: t,
        t1: t + step.beats,
        man: placeFoot(manFeet, step, step.man, man, manTo, step.dir === 'close', close),
        lady: placeFoot(ladyFeet, ladyStep, step.lady, lady, ladyTo, step.lady.includes('closes'), ladyClose),
        positionFrom: position,
        positionTo: step.position,
        riseFrom: rise,
        swayFrom: sway,
        swayTo: swayValue(step.sway),
      };
      events.push(ev);
      t = ev.t1;
      rise = step.rise[1];
      sway = ev.swayTo;
      man = manTo;
      lady = ladyTo;
      position = step.position;
    });
  });
  return {
    events,
    beats: t,
    startMan,
    startPosition: entries.length ? getFigure(entries[0]!.figureId).start.position : 'closed',
  };
}

/** Moves the stepping foot in `feet` and returns the step. */
function placeFoot(feet: Feet, step: Step, action: string, from: Body, to: Body, closing: boolean, close?: Body): DancerStep {
  // Reach past the body on a long heel lead. Step directions are the
  // leader's, so on a back step the follower is the one driving forward.
  const facing = dir(from.heading);
  const travel = sub(to.pos, from.pos);
  const along = travel.x * facing.x + travel.y * facing.y;
  const drive = step.count === '1' && along > .8;
  // Every forward step on one leads with the heel. Read it from the dancer's
  // own action, since a pivot or a promenade step travels off the facing line.
  const driving = step.weight && !closing && step.count === '1';
  const heel = driving && /^[LR]F (diag )?fwd/.test(action);
  // Footwork describes the leader, so resolve a toe reach from the travel.
  const toe = driving && !heel && along < 0
    && (step.footwork === 'HT' || step.footwork === 'TH')
    && Math.abs(along) > Math.max(.35, .6 * len(travel));
  const reach = drive ? (step.dir === 'back' ? .05 : .025) : 0;
  // Without weight the body stays behind, so the foot reaches out on its own.
  const way = resolveDirection(step.dir, step.foot);
  const point = !step.weight && !step.manHolds && way !== null ? scale(dir(to.heading + way * EIGHTH), step.length) : { x: 0, y: 0 };
  const under = add(local(close ?? to, reach, footOffset(step.foot, step.dir)), point);
  // Close against the supporting foot, allowing a little drift on a turn.
  const beside = local({ pos: feet[step.foot === 'L' ? 'R' : 'L'], heading: to.heading }, 0, 2 * footOffset(step.foot, 'close'));
  const drift = sub(under, beside);
  const footTo = step.manHolds
    ? feet[step.foot]
    : closing ? add(beside, scale(drift, Math.min(1, (CLOSE_DRIFT + HEEL_TURN_DRIFT * Math.max(0, Math.abs(step.turn) - 1)) / (len(drift) || 1)))) : under;
  const out: DancerStep = {
    foot: step.foot,
    contact: heel ? 'heel' : toe ? 'toe' : 'neutral',
    weight: step.weight,
    hold: step.manHolds,
    closing,
    footFrom: feet[step.foot],
    footTo,
    footHeading: to.heading,
    bodyFrom: from,
    bodyTo: to,
    before: { ...feet },
  };
  feet[step.foot] = footTo;
  // Carry the supporting foot's swivel into the next swing.
  feet.headingL = feet.headingR = to.heading;
  return out;
}

/** Index of the event playing at beat `t` (clamped to the timeline). */
export function eventAt(timeline: Timeline, t: number): number {
  const ev = timeline.events;
  if (!ev.length) return -1;
  let lo = 0;
  let hi = ev.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ev[mid]!.t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Floor positions of every foot placement, for drawing footprints. */
export function footprints(timeline: Timeline): { man: DancerStep[]; lady: DancerStep[] } {
  return { man: timeline.events.map((e) => e.man), lady: timeline.events.map((e) => e.lady) };
}

