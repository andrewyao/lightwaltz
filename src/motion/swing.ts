import { eventAt, FOOT_HALF_WIDTH, TEMPLATES, type DancerStep, type StepEvent, type Timeline } from './choreography';
import { add, clamp, dir, dist, lerp, lerp2, local, scale, smoothstep, sub, type Body, type Vec2 } from './geometry';

export interface FootState {
  pos: Vec2;
  heading: number;
  /** Share of the dancer's weight carried by this shoe. */
  support: number;
  /** Zero at either end of the step, one halfway through the brush. */
  swing: number;
  /** Share of the way from the last footprint to the next. */
  progress: number;
  /** Positive for a pointed toe, negative for a heel lead. */
  pitch: number;
  /** Flexion reserved for this leg as it accepts weight or folds to pass. */
  bend: number;
}

export interface DancerFrame {
  body: Body;
  feet: { L: FootState; R: FootState };
  rise: number;
  /** 1 standing tall on easy knees, 0 ready to dance. */
  tall: number;
  compression: number;
  /** Length of the drive being lowered into, in metres. */
  stride: number;
  sway: number;
  twist: number;
  promenade: number;
}

// Blend the velocities on both sides of a step boundary. Integrating
// smoothstep gives a position correction that vanishes with its first
// two derivatives at the edge. Overlap the blends on a closing step
// so travel continues into the next drive as the feet collect.
function blendAt(a: StepEvent | undefined, b: StepEvent | undefined, distance: number) {
  if (!a || !b || held(a) || held(b) || a.step.settles) return 0;
  const radius = .9 * Math.min(actionBeats(a), actionBeats(b));
  const x = Math.max(0, 1 - distance / radius);
  return radius * x ** 3 * (4 - x) / 16;
}

/**
 * When the body turns for a step: from the beat until the weight is on the new
 * foot. Starting sooner would wind the hips up over a full stride. A pivot turns on the foot that
 * has just landed instead.
 */
function turning(tl: Timeline, i: number): [number, number] {
  const ev = tl.events[i]!;
  const land = transferBeat(ev);
  const { count, dir: way, turn } = ev.step;
  if (count === '1' && (way === 'back' || way === 'fwd') && Math.abs(turn) >= 2) return [land, land + .95 * actionBeats(ev)];
  return [Math.max(0, ev.t0 - .05), land + .37 * actionBeats(ev)];
}

function headingAt(tl: Timeline, i: number, t: number) {
  const from = Math.max(0, i - 2);
  let heading = tl.events[from]!.man.bodyFrom.heading;
  for (let k = from; k <= Math.min(i + 1, tl.events.length - 1); k++) {
    const { bodyFrom, bodyTo } = tl.events[k]!.man;
    const [start, end] = turning(tl, k);
    heading += (bodyTo.heading - bodyFrom.heading) * smoothstep((t - start) / (end - start));
  }
  return heading;
}

/** Where she stands and faces against him, opening into promenade over the step before. */
function holdAt(tl: Timeline, i: number, t: number) {
  const from = Math.max(0, i - 2);
  const start = TEMPLATES[tl.events[from]!.positionFrom];
  const at = { ...start };
  for (let k = from; k <= Math.min(i + 1, tl.events.length - 1); k++) {
    const e = tl.events[k]!;
    if (e.positionFrom === e.positionTo) continue;
    const opens = e.positionTo === 'promenade' && k > 0;
    const begin = opens ? Math.max(tl.events[k - 1]!.t0, e.t0 - .9) : e.t0;
    const end = opens ? e.t0 + .8 * actionBeats(e) : e.t0 + actionBeats(e);
    const v = smoothstep((t - begin) / (end - begin));
    const a = TEMPLATES[e.positionFrom], b = TEMPLATES[e.positionTo];
    for (const key of ['fwd', 'left', 'facing'] as const) at[key] += v * (b[key] - a[key]);
  }
  return at;
}

/** Beats by which the bodies start forward out of a preparation before the count, ahead of the foot. */
const FALL = .6;

/** Progress of the drive out of a preparation: from rest, gathering to the pace of the steps that follow. */
function falling(sinceCount: number): number {
  const span = 1 + FALL, x = clamp((sinceCount + FALL) / span, 0, 1);
  return x ** 2 * (3 - 2 * x) + span * (x ** 3 - x ** 2);
}

/** Where the couple's shared centre has travelled to. */
function centreAt(tl: Timeline, t: number): Vec2 {
  const i = eventAt(tl, t);
  const e = tl.events[i]!;
  const prev = tl.events[i - 1];
  const next = tl.events[i + 1];
  const dt = actionBeats(e);
  const raw = clamp((t - e.t0) / dt, 0, 1);
  // A held step settles into its shape instead of stopping dead.
  const u = held(e) ? Math.sin((raw * Math.PI) / 2)
    : e.step.settles ? smoothstep(raw) : prev?.step.settles ? falling(t - e.t0) : raw;
  const before = blendAt(prev, e, dt * u);
  const after = blendAt(e, next, dt * (1 - u));
  const curve = (a: number, b: number, previous: number, following: number) => {
    const velocity = (b - a) / dt;
    return lerp(a, b, u)
      + before * (velocity - (a - previous) / (prev ? actionBeats(prev) : dt))
      + after * ((following - b) / (next ? actionBeats(next) : dt) - velocity);
  };
  const middle = (m: Body, l: Body) => lerp2(m.pos, l.pos, 0.5);
  const a = middle(e.man.bodyFrom, e.lady.bodyFrom);
  const b = middle(e.man.bodyTo, e.lady.bodyTo);
  const c = prev ? middle(prev.man.bodyFrom, prev.lady.bodyFrom) : a;
  const d = next ? middle(next.man.bodyTo, next.lady.bodyTo) : b;
  const centre = { x: curve(a.x, b.x, c.x, d.x), y: curve(a.y, b.y, c.y, d.y) };
  // Before the sideways swing has run out, the bodies already fall forward.
  if (e.step.settles && next && !next.step.settles) return add(centre, scale(sub(d, b), falling(t - e.t1)));
  return centre;
}

/**
 * Where her hips stand from his: how far away, and how far round to his right
 * from straight ahead. Face to face their right sides meet, so she stands to his right.
 * `facing` is her heading from his. She comes round as they open.
 */
export function standing(facing: number) {
  const right = lerp(.12, .085, smoothstep(Math.abs(Math.PI - facing) / (Math.PI / 6)));
  return { distance: Math.hypot(.224, right), round: Math.atan2(right, .224) };
}
const CLOSED = Math.atan2(TEMPLATES.closed.left, TEMPLATES.closed.fwd);

/** The bodies turned as at `t`, over ground covered as at `t + lead`. */
function travel(tl: Timeline, t: number, lead = 0) {
  const i = eventAt(tl, t);
  const centre = centreAt(tl, clamp(t + lead, 0, tl.beats));
  const heading = headingAt(tl, i, t);
  const { facing, fwd: forward, left } = holdAt(tl, i, t);
  // The hips settle inside the foot tracks in close hold. Keep the
  // charted foot placements and path unchanged.
  const bearing = Math.atan2(left, forward);
  const { distance, round } = standing(facing);
  const offset = scale(dir(heading + bearing - CLOSED - round), distance);
  const man = { pos: add(centre, scale(offset, -0.5)), heading };
  const lady = { pos: add(centre, scale(offset, 0.5)), heading: heading + facing };
  return { man, lady, facing, bearing };
}

// A foot closed without weight touches the floor with the toe only, so it
// reads as still free when it steps again with the same foot.
const TOE_TOUCH = 0.3;

function contactPitch(step: DancerStep) {
  return step.contact === 'heel' ? -.12 : step.contact === 'toe' ? .09 : 0;
}

/** Share of the passing knee's fold that a closing knee takes. In the video it stays within 10 degrees of straight. */
const CLOSING_BEND = .15;

/**
 * How far the standing knee gives under the weight. After the feet close on
 * three it sinks to load the next drive. Elsewhere it must be free to push.
 */
const GIVE = 1.4, CUSHION = .25;

/** Shares of a swing in which the foot gathers speed, and slows to the floor. */
const GATHER = .35, SETTLE = .25;

/**
 * Progress of a swinging foot. It sets off with the body and travels steadily
 * beneath it all the way, rather than darting ahead to wait for the weight.
 */
export function glide(u: number): number {
  const pace = 1 / (1 - (GATHER + SETTLE) / 2);
  if (u < GATHER) return pace * u ** 2 / (2 * GATHER);
  if (u > 1 - SETTLE) return 1 - pace * (1 - u) ** 2 / (2 * SETTLE);
  return pace * (u - GATHER / 2);
}

function feetAt(
  step: DancerStep, phase: number, body: Body, fromTouch: boolean,
  landing: DancerStep | undefined, load: number, sinks: boolean,
): DancerFrame['feet'] {
  const left = step.foot === 'L';
  // The old support releases gradually. Let the pelvis travel first,
  // then catch up to the same footprint without delaying the beat.
  const release = landing && landing.foot !== step.foot ? 1 - load : 0;
  const u = step.hold ? 0 : phase * (1 - release ** 2);
  const v = glide(u);
  const touch = lerp(fromTouch ? 1 : 0, step.weight ? 0 : 1, v);
  const swing = Math.sin(Math.PI * u);
  // Fold the trailing knee before the foot passes the body. As that
  // leg reaches, the other knee absorbs the weight over a flat foot.
  const fold = smoothstep(u / 0.34) * (1 - smoothstep((u - 0.34) / 0.49));
  const cushion = load * (1 - smoothstep((phase - 0.29) / 0.71));
  const moving = lerp2(step.footFrom, step.footTo, v);
  const length = dist(step.footFrom, step.footTo);
  const beside = step.closing || dist(step.footTo, left ? step.before.R : step.before.L) < .25;
  // Brush past the standing leg on the way to the next footprint.
  const brush = swing ** 2 * smoothstep((length - 0.38) / 0.45);
  const pos = lerp2(moving, local(body, 0, left ? FOOT_HALF_WIDTH : -FOOT_HALF_WIDTH), brush * 0.14);
  const reach = smoothstep((u - .28) / .52);
  // On the final step there may be no subsequent swing. Continue the
  // receiving foot's roll through the same loading interval either way.
  const receiving = landing?.foot === step.foot;
  const support = receiving ? load : release;
  const free = {
    pos,
    progress: v,
    heading: lerp(left ? step.before.headingL : step.before.headingR, step.footHeading, step.hold ? smoothstep(phase) : v),
    swing,
    support,
    pitch: reach * contactPitch(step) * (1 - support) + TOE_TOUCH * touch,
    // A leg closing or crossing draws in almost straight. Only a passing one folds.
    bend: (beside ? CLOSING_BEND : 1) * (fold + 0.55 * swing ** 2) * smoothstep(length / 0.68),
  };
  const planted = {
    pos: left ? step.before.R : step.before.L,
    heading: lerp(step.bodyFrom.heading, step.bodyTo.heading, smoothstep(phase)),
    swing: 0,
    progress: 0,
    support: 1 - support,
    pitch: landing && !receiving ? contactPitch(landing) * release : 0,
    bend: landing && !receiving ? (sinks && landing.closing ? GIVE : CUSHION) * cushion : 0,
  };
  return left ? { L: free, R: planted } : { L: planted, R: free };
}

interface SwingPoint {
  t: number;
  rise: number;
  sway: number;
  drive?: StepEvent;
  /** Share of the drive's lowering to take. */
  depth?: number;
  carry?: number;
  tall?: number;
  /** Share of the upswing in which the standing leg straightens. */
  push?: number;
}

interface Swing {
  vertical: SwingPoint[];
  lateral: SwingPoint[];
}

/** Sway at each end of the preparation's swing, as a share of a full sway. */
const PENDULUM = .5;
const swings = new WeakMap<Timeline, Swing>();

// One low point and one crest per travelling bar. An extra foot change
// on an & count doesn't restart the body's swing.
function swingPoints(tl: Timeline): Swing {
  const cached = swings.get(tl);
  if (cached) return cached;
  const vertical: SwingPoint[] = [], lateral: SwingPoint[] = [];
  const addPoint = (point: SwingPoint) => {
    vertical.push(point);
    lateral.push(point);
  };
  addPoint({ t: 0, rise: 0, sway: 0, tall: tl.events[0]?.step.settles ? 1 : 0 });
  for (const [i, e] of tl.events.entries()) {
    const { count, rise, weight, position } = e.step;
    if (held(e)) {
      const shape = { rise: 0, sway: .4 * e.swayTo, drive: e };
      addPoint({ ...shape, t: e.t0 + .6 });
      addPoint({ ...shape, t: e.t1 - .45 });
      addPoint({ t: e.t1, rise: 0, sway: 0 });
    } else if (e.step.settles) {
      // Swing like a pendulum, down through the middle and up over each foot,
      // leaning away from the side it swings to.
      addPoint({ t: e.t0 + .42, rise: 0, sway: 0, drive: e, depth: .6 });
      addPoint({ t: e.t0 + .92, rise: 0, sway: e.step.foot === 'L' ? -PENDULUM : PENDULUM, tall: 1 });
    } else if (count === '1') {
      // A chassé is danced on straight legs from two, so the push comes sooner.
      const chasse = tl.events[i + 2]?.step.count === '&' && tl.events[i + 1]?.step.count === '2';
      addPoint({ t: e.t0 + .58, rise: 0, sway: 0, drive: e, push: chasse ? CHASSE_PUSH : PUSH });
    } else if (tl.events[i - 1]?.step.settles) {
      // Load the standing knee, to drive off it.
      addPoint({ t: e.t0 + .1, rise: 0, sway: 0, drive: e, depth: .7 });
      // Pass over the foot without stopping, on the way into the first bar.
      addPoint({ t: e.t0 + .85, rise: 0, sway: 0, tall: .3 });
    } else if (count === '3') {
      const scale = !weight ? .8 : position === 'closed' ? 1 : .9;
      const height = rise[0] * scale;
      // A chassé can straighten on three, and a tumble turn changes
      // sides. Retain the sway on two without interrupting the rise.
      if (height && e.swayFrom && e.swayFrom !== e.swayTo) {
        lateral.push({ t: e.t0 - .25, rise: 0, sway: .75 * e.swayFrom });
      }
      addPoint({ t: e.t0 + .39 * e.step.beats, rise: height, sway: e.swayTo * (.4 + .6 * height), carry: rise[1] });
    } else if (count === '2' && tl.events[i + 1]?.step.rise[0] === 0) {
      // Small rise over a heel pull before a flat third count.
      addPoint({ t: e.t0 + .25, rise: e.riseFrom, sway: .35 * e.swayTo });
    }
  }
  if (vertical.at(-1)!.t < tl.beats) addPoint({ t: tl.beats, rise: 0, sway: 0 });
  const swing = { vertical, lateral };
  swings.set(tl, swing);
  return swing;
}

// Sway has momentum through the bottom of the arc. At a reversal,
// including consecutive bars shaped to the same side, ease to rest.
function swaySpeed(points: SwingPoint[], i: number) {
  const a = points[i - 1], b = points[i]!, c = points[i + 1];
  if (!a || !c || (b.sway - a.sway) * (c.sway - b.sway) <= 0) return 0;
  return 1.5 * (c.sway - a.sway) / (c.t - a.t);
}

function interval(points: SwingPoint[], t: number) {
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!, b = points[hi]!;
  const dt = b.t - a.t;
  return { a, b, lo, hi, dt, u: clamp((t - a.t) / dt, 0, 1) };
}

function swayAt(points: SwingPoint[], t: number) {
  const { a, b, lo, hi, dt, u } = interval(points, t);
  return lerp(a.sway, b.sway, smoothstep(u)) + dt * u * (1 - u)
    * ((1 - u) * swaySpeed(points, lo) - u * swaySpeed(points, hi));
}

function driveShape(e: StepEvent) {
  const stride = e.step.length * (held(e) ? 1.7 : 1);
  // Neither shoulder swings ahead on a step to the side, or through in promenade.
  const contra = e.step.dir === 'side' || e.positionFrom === 'promenade' ? 0 : (e.step.foot === 'L' ? 1 : -1) * (e.step.dir === 'back' ? -1 : 1);
  return { stride, contra };
}

/** Share of the upswing in which the standing leg straightens, and of the downswing before the knees give. */
const PUSH = .45, CHASSE_PUSH = .3, CHASSE_TALL = 2.2, KEEP = .05;

/** How tall the legs stand at a point of the swing: fully at any real crest. */
const tallAt = ({ tall, rise }: SwingPoint) => tall ?? Math.min(1, 2 * rise);

function swingAt(tl: Timeline, t: number) {
  const { vertical, lateral } = swingPoints(tl);
  const { a, b, u } = interval(vertical, t);
  const sway = swayAt(lateral, t);
  const phase = .5 - .5 * Math.cos(Math.PI * u);
  const tall = lerp(tallAt(a), tallAt(b), phase);
  const drive = a.drive ?? b.drive;
  if (!drive) return { rise: lerp(a.rise, b.rise, phase), tall, compression: 0, stride: 0, contra: 0, sway };
  if (a.drive && b.drive) {
    // Carry the weight directly into a lunge or held shape.
    const from = driveShape(a.drive), to = driveShape(b.drive);
    return {
      rise: 0, tall, compression: 1, sway,
      stride: lerp(from.stride, to.stride, phase),
      contra: lerp(from.contra, to.contra, phase),
    };
  }

  // The knees release first on the upswing. The heels settle first on
  // the way down, retaining a little height after a whisk.
  const lift = a.drive ? phase + .42 * phase * (1 - phase)
    : 1 - phase + (a.carry ?? 0) * phase * (1 - phase);
  const height = a.drive ? b.rise : a.rise;
  const rise = height * Math.max(0, 1.12 * lift - .12) ** 2;
  // The standing leg pushes straight off the low point to power the next step,
  // well before the feet finish rising, and stays straight until the crest has passed.
  // A lunge or a preparation has no crest to push for, and eases evenly.
  const crest = a.drive ? b : a;
  const straight = !crest.rise ? lift : a.drive ? smoothstep(u / (a.push ?? PUSH)) : 1 - smoothstep((u - KEEP) / (1 - KEEP));
  const compression = ((a.drive ? a : b).depth ?? 1) * (1 - straight);
  // Its short steps leave room to stand up over them before the feet have risen.
  const early = a.push === CHASSE_PUSH ? CHASSE_TALL * (1 - rise) : 0;
  return { rise, tall: straight * (tallAt(crest) + early), compression, sway, ...driveShape(drive) };
}

/** How far each dancer's shoulders open in promenade: his back from her, and hers from square to him. */
const OPEN = { man: .35, lady: .72 };

/** A step charted over more than one beat is danced in one beat, then held. */
const held = (e: StepEvent): boolean => e.t1 - e.t0 > 1;
const actionBeats = (e: StepEvent): number => Math.min(e.t1 - e.t0, 1);

// Land the long drive near maximum compression, with the hips still
// between the feet. Allow more of the count to collect on three.
export function transferBeat(ev: StepEvent): number {
  // In a preparation the foot comes late, to catch a body already on its way.
  const fraction = ev.step.settles && ev.step.count === '1' ? 0.78 : ev.step.count === '1' ? 0.6 : ev.step.count === '2' ? 0.63 : 0.68;
  return lerp(ev.t0, ev.t0 + actionBeats(ev), fraction);
}

/**
 * How far ahead of the beat the bodies travel, in beats. It stays steady: a
 * surge on each step would make them lurch and stall.
 */
const BODY_LEAD = .09;

export function frames(tl: Timeline, i: number, u: number): { man: DancerFrame; lady: DancerFrame; swinging: number; takeoff: number } {
  const ev = tl.events[i]!;
  const t = lerp(ev.t0, ev.t1, u);
  // As weight transfers, release the old supporting foot into the
  // following swing. Use one clock for both feet, including syncopations.
  const next = tl.events[i + 1];
  const previous = tl.events[i - 1];
  const contact = t >= transferBeat(ev) ? ev : previous;
  const load = contact ? smoothstep((t - transferBeat(contact)) / (.26 * actionBeats(contact))) : 1;
  const swingStep = contact === ev && next ? next : ev;
  const prev = swingStep === ev ? previous : ev;
  // The trailing foot stays where it is until a held step is nearly over.
  // From rest, it waits for the body to move off first.
  const rested = swingStep.step.settles && !prev ? swingStep.t0 + .28 : prev?.step.settles && !swingStep.step.settles ? prev.t1 - .15 : 0;
  const takeoff = Math.max(rested, prev ? Math.max(transferBeat(prev), held(prev) ? prev.t1 - 0.4 : 0) : swingStep.t0);
  const landing = transferBeat(swingStep);
  const phase = clamp((t - takeoff) / (landing - takeoff), 0, 1);
  const delay = .14 * smoothstep(t / .6) * smoothstep((tl.beats - t) / .5);
  // The body is already on its way when a foot leaves, and the foot passes
  // beneath it to catch the weight.
  const passing = prev?.man.weight && prev.lady.weight && !held(prev) && !prev.step.settles
    ? .03 * (landing - takeoff) * load * Math.sin(Math.PI * phase) ** 2 : 0;
  const lead = BODY_LEAD * smoothstep(t / .6) * smoothstep((tl.beats - t) / .5);
  const { man, lady, facing, bearing } = travel(tl, t - delay + passing, lead);
  const ahead = travel(tl, Math.min(tl.beats, t + .27));
  const feet = (who: 'man' | 'lady', body: Body) => {
    // A touch or a hold leaves the current supporting leg loaded.
    let k = swingStep === ev ? i - 1 : i;
    while (k >= 0 && tl.events[k]![who].hold) k--;
    const last = tl.events[k]?.[who];
    const touched = !!last && !last.weight && last.foot === swingStep[who].foot;
    const landed = contact?.[who].weight ? contact[who] : undefined;
    return feetAt(swingStep[who], phase, body, touched, landed, load, contact?.step.count === '3');
  };
  const { rise, tall, compression, stride, sway, contra } = swingAt(tl, t);
  const shoulders = clamp((ahead.man.heading - man.heading) * 0.85 + contra * compression * 0.55, -0.55, 0.55);
  const promenade = clamp((Math.PI - facing) / (Math.PI * 110 / 180), 0, 1);
  // Follow the line between the partners as they change sides, to keep the
  // frame within reach. In promenade the shoulders open with the hips.
  const twist = lerp(bearing, CLOSED, OPEN.man * promenade) + 0.34 + 0.6 * shoulders;
  const shared = { rise, tall, compression, stride, promenade };
  return {
    swinging: swingStep === ev ? i : i + 1,
    takeoff,
    man: { ...shared, body: man, feet: feet('man', man), sway, twist },
    lady: { ...shared, body: lady, feet: feet('lady', lady), sway: -sway, twist: twist + lerp(0.8, OPEN.lady, promenade) * (Math.PI - facing) },
  };
}
