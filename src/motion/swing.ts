import { eventAt, FOOT_HALF_WIDTH, TEMPLATES, type DancerStep, type StepEvent, type Timeline } from './choreography';
import { add, clamp, dir, dist, lerp, lerp2, local, scale, smoothstep, type Body, type Vec2 } from './geometry';

export interface FootState {
  pos: Vec2;
  heading: number;
  lift: number;
  /** Zero during support, one halfway through a free swing. */
  swing: number;
  /** Positive for a pointed toe, negative for a heel lead. */
  pitch: number;
  /** Flexion reserved for this leg as it accepts weight or folds to pass. */
  bend: number;
}

export interface DancerFrame {
  body: Body;
  feet: { L: FootState; R: FootState };
  rise: number;
  compression: number;
  /** Length of the drive being lowered into, in metres. */
  stride: number;
  sway: number;
  twist: number;
  promenade: number;
}

// Round off the velocity changes either side of each beat. The integral
// of a linear velocity blend is quadratic, with the same slope at the
// join even when a full count is followed by a half count.
function travel(tl: Timeline, t: number) {
  const i = eventAt(tl, t);
  const e = tl.events[i]!;
  const prev = tl.events[i - 1];
  const next = tl.events[i + 1];
  const dt = actionBeats(e);
  const raw = clamp((t - e.t0) / dt, 0, 1);
  // A held step settles into its shape instead of stopping dead.
  const u = held(e) ? Math.sin((raw * Math.PI) / 2) : raw;
  const nearStart = u < 0.5;
  const beside = nearStart ? prev : next;
  // Velocities don't carry across a hold, so the hold stays still.
  const other = held(e) || (beside && held(beside)) ? undefined : beside;
  const otherDt = other ? actionBeats(other) : dt;
  const radius = Math.min(dt, otherDt) * 0.5;
  const overlap = Math.max(0, radius - dt * Math.min(u, 1 - u));
  const blend = other ? overlap ** 2 / (4 * radius) : 0;
  const curve = (a: number, b: number, c: number) => {
    const current = (b - a) / dt;
    const adjacent = (nearStart ? a - c : c - b) / otherDt;
    return lerp(a, b, u) + blend * (nearStart ? current - adjacent : adjacent - current);
  };
  const middle = (m: Body, l: Body) => lerp2(m.pos, l.pos, 0.5);
  const a = middle(e.man.bodyFrom, e.lady.bodyFrom);
  const b = middle(e.man.bodyTo, e.lady.bodyTo);
  const c = nearStart && prev ? middle(prev.man.bodyFrom, prev.lady.bodyFrom)
    : !nearStart && next ? middle(next.man.bodyTo, next.lady.bodyTo) : nearStart ? a : b;
  const centre = { x: curve(a.x, b.x, c.x), y: curve(a.y, b.y, c.y) };
  const h0 = e.man.bodyFrom.heading;
  const h1 = e.man.bodyTo.heading;
  const heading = curve(h0, h1, nearStart ? prev?.man.bodyFrom.heading ?? h0 : next?.man.bodyTo.heading ?? h1);
  const from = TEMPLATES[e.positionFrom];
  const to = TEMPLATES[e.positionTo];
  const v = smoothstep(u);
  const facing = lerp(from.facing, to.facing, v);
  const forward = lerp(from.fwd, to.fwd, v);
  const left = lerp(from.left, to.left, v);
  // The hips settle inside the foot tracks in close hold. Keep the
  // charted foot placements and path unchanged.
  const bearing = Math.atan2(left, forward);
  const offset = scale(dir(heading + bearing), 0.252);
  const man = { pos: add(centre, scale(offset, -0.5)), heading };
  const lady = { pos: add(centre, scale(offset, 0.5)), heading: heading + facing };
  return { man, lady, facing, bearing };
}

// A foot closed without weight touches the floor with the toe only, so it
// reads as still free when it steps again with the same foot.
const TOE_TOUCH = 0.3;

function feetAt(step: DancerStep, u: number, body: Body, fromTouch: boolean): DancerFrame['feet'] {
  const left = step.foot === 'L';
  const v = smoothstep(u);
  const touch = lerp(fromTouch ? 1 : 0, step.hold ? (fromTouch ? 1 : 0) : step.weight ? 0 : 1, v);
  const swing = Math.sin(Math.PI * u);
  // Fold the trailing knee before the foot passes the body. As that
  // leg reaches, the other knee absorbs the weight over a flat foot.
  const fold = smoothstep(u / 0.34) * (1 - smoothstep((u - 0.34) / 0.49));
  const load = smoothstep(u / 0.29) * (1 - smoothstep((u - 0.29) / 0.71));
  const moving = lerp2(step.footFrom, step.footTo, v);
  const length = dist(step.footFrom, step.footTo);
  // Keep the brush light so the free foot can reach ahead of the hips.
  const brush = swing ** 2 * smoothstep((length - 0.38) / 0.45);
  const pos = lerp2(moving, local(body, 0, left ? FOOT_HALF_WIDTH : -FOOT_HALF_WIDTH), brush * 0.14);
  const fwd = dir(step.bodyFrom.heading);
  const dx = step.bodyTo.pos.x - step.bodyFrom.pos.x;
  const dy = step.bodyTo.pos.y - step.bodyFrom.pos.y;
  const drive = clamp((dx * fwd.x + dy * fwd.y) / 0.4, -1, 1);
  const reach = smoothstep((u - 0.23) / 0.42) * (1 - smoothstep((u - 0.7) / 0.3));
  const free = {
    pos,
    heading: lerp(left ? step.before.headingL : step.before.headingR, step.footHeading, v),
    swing,
    lift: fold * Math.min(0.027, length * 0.06),
    pitch: reach * (drive < 0 ? -0.17 : -0.16) * drive + TOE_TOUCH * touch,
    bend: (fold + 0.55 * swing ** 2) * smoothstep(length / 0.68),
  };
  const planted = {
    pos: left ? step.before.R : step.before.L,
    heading: lerp(step.bodyFrom.heading, step.bodyTo.heading, v),
    swing: 0,
    lift: 0,
    pitch: 0,
    bend: 0.48 * load,
  };
  return left ? { L: free, R: planted } : { L: planted, R: free };
}

// Finish the rise as the feet collect on three. A held step or an open
// finish leaves less room to extend than closing with a weight change.
function crest(three: StepEvent) {
  const { rise, weight, position } = three.step;
  const scale = !weight ? 0.8 : position === 'closed' ? 1 : 0.9;
  return { t: three.t0 + 0.36 * three.step.beats, height: rise[0] * scale };
}

// Float at the top of three, then lower at the end of the count, so the
// fall leads into the next one instead of starting as soon as the rise peaks.
const FLOAT = 0.62;
function lowering(three: StepEvent, t: number, continues: boolean): number {
  const high = crest(three);
  const settle = three.t1 + (continues ? 0.18 : 0);
  const fall = Math.max(high.t, three.t0 + FLOAT * three.step.beats);
  return lerp(high.height, three.step.rise[1], smoothstep((t - fall) / (settle - fall)));
}

// Keep a single rise through syncopations on either count. Use the
// chart's actual bar boundaries, since a pivot can add a half beat.
function riseAt(tl: Timeline, i: number, t: number): number {
  let first = i;
  while (first > 0 && tl.events[first]!.step.count !== '1' && tl.events[first - 1]!.step.count !== '3') first--;
  const one = tl.events[first]!;
  if (one.step.count !== '1') return 0; // standalone reverse pivot

  // The heels finish settling as the knees absorb weight. A whisk
  // retains a partial rise into the following promenade step.
  const previous = tl.events[first - 1];
  const beat = t - one.t0;
  if (previous?.step.count === '3' && beat < 0.18) return lowering(previous, t, true);
  if (beat < 0.58) return one.riseFrom * (1 - smoothstep((beat - 0.18) / 0.4));

  let last = first;
  while (last + 1 < tl.events.length && tl.events[last]!.step.count !== '3') last++;
  const three = tl.events[last]!;
  const high = crest(three);
  if (high.height === 0) {
    // A heel pull has only a small rise, then a flat third step.
    return one.step.rise[1] * smoothstep((beat - 0.58) / 0.5) * (1 - smoothstep(beat - 1.08));
  }
  if (t >= high.t) return lowering(three, t, tl.events[last + 1]?.step.count === '1');
  const start = one.t0 + 1.02;
  return high.height * smoothstep((t - start) / (high.t - start));
}

/** A step charted over more than one beat is danced in one beat, then held. */
const held = (e: StepEvent): boolean => e.t1 - e.t0 > 1;
const actionBeats = (e: StepEvent): number => Math.min(e.t1 - e.t0, 1);

// Land the long drive near maximum compression, with the hips still
// between the feet. Allow more of the count to collect on three.
export function transferBeat(ev: StepEvent): number {
  const fraction = ev.step.count === '1' ? 0.6 : ev.step.count === '2' ? 0.63 : 0.7;
  return lerp(ev.t0, ev.t0 + actionBeats(ev), fraction);
}

export function frames(tl: Timeline, i: number, u: number): { man: DancerFrame; lady: DancerFrame } {
  const ev = tl.events[i]!;
  const t = lerp(ev.t0, ev.t1, u);
  // The foot arrives ahead of the weight. Sample a little further along
  // the same turn for the ribcage so the frame leads the hips.
  const delay = 0.12 * smoothstep(t / 0.5) * smoothstep((tl.beats - t) / 0.5);
  const { man, lady, facing, bearing } = travel(tl, t - delay);
  const ahead = travel(tl, Math.min(tl.beats, t + 0.27));
  // As weight transfers, release the old supporting foot into the
  // following swing. Use one clock for both feet, including syncopations.
  const next = tl.events[i + 1];
  const previous = tl.events[i - 1];
  const swingStep = t >= transferBeat(ev) && next ? next : ev;
  const prev = swingStep === ev ? previous : ev;
  // The trailing foot stays where it is until a held step is nearly over.
  const takeoff = prev ? Math.max(transferBeat(prev), held(prev) ? prev.t1 - 0.4 : 0) : swingStep.t0;
  const landing = transferBeat(swingStep);
  const phase = clamp((t - takeoff) / (landing - takeoff), 0, 1);
  // Look past holds to the foot's last real movement.
  const touched = (who: 'man' | 'lady') => {
    let k = swingStep === ev ? i - 1 : i;
    while (k >= 0 && tl.events[k]![who].hold) k--;
    const last = tl.events[k]?.[who];
    return !!last && !last.weight && last.foot === swingStep[who].foot;
  };
  const rise = riseAt(tl, i, t);
  // Let the weight sink through the stride and transfer onto the new
  // supporting leg before rising. Carry the release into the next count.
  const drive = [ev, next, previous, tl.events[i - 2]].find(e => e?.step.count === '1' && e.step.weight);
  let compression = 0;
  let contra = 0;
  let stride = drive?.step.length ?? 0;
  if (drive) {
    const start = Math.max(0, drive.t0 - 0.31);
    const low = drive.t0 + 0.58;
    // Straighten the knees as the rise starts on 2.
    const release = drive.t0 + 1.5;
    compression = smoothstep((t - start) / (low - start)) * (1 - smoothstep((t - low) / (release - low)));
    contra = (drive.step.foot === 'L' ? 1 : -1) * (drive.step.dir === 'back' ? -1 : 1);
  }
  // Stay down through a held lunge or oversway, and rise out of it at the end.
  if (held(ev) && ev.step.weight) {
    compression = Math.max(compression, smoothstep((t - ev.t0) / 0.6) * (1 - smoothstep((t - ev.t1 + 0.45) / 0.45)));
    // A lunge sits deeper than a passing stride of the same length.
    stride = Math.max(stride, ev.step.length * 1.2);
  }
  const lead = clamp((ahead.man.heading - man.heading) * 0.85 + contra * compression * 0.32, -0.55, 0.55);
  const sway = lerp(ev.swayFrom, ev.swayTo, smoothstep(u)) * (0.4 + 0.6 * rise);
  const promenade = clamp((Math.PI - facing) / (Math.PI * 110 / 180), 0, 1);
  // Follow the line between the partners as they change sides. Share
  // most of the turn through the shoulders to keep a rigid frame within
  // reach in promenade and wing, while allowing a small shoulder lead.
  const twist = bearing + 0.34 + 0.36 * lead;
  const shared = { rise, compression, stride, promenade };
  return {
    man: { ...shared, body: man, feet: feetAt(swingStep.man, phase, man, touched('man')), sway, twist },
    lady: { ...shared, body: lady, feet: feetAt(swingStep.lady, phase, lady, touched('lady')), sway: -sway, twist: twist + 0.8 * (Math.PI - facing) },
  };
}
