/**
 * Poses both dancers at a beat of the timeline. Positions are in Three.js
 * world space: y is up, floor x is model x, floor z is minus model y.
 */
import { hold, type Palm } from './hold';
import { WAIST_HEIGHT } from './torso';
import { Vector3 } from 'three';
import { eventAt, type StepEvent, type Timeline } from './choreography';
import { add, clamp, EIGHTH, lerp, scale, smoothstep, sub, type Body, type Vec2 } from './geometry';
import { frames, type DancerFrame, type FootState } from './swing';

export const JOINTS = [
  'pelvis',
  'waist',
  'chest',
  'neck',
  'head',
  'headFront',
  'lShoulder',
  'lElbow',
  'lWrist',
  'lHand',
  'rShoulder',
  'rElbow',
  'rWrist',
  'rHand',
  'lHip',
  'lKnee',
  'lAnkle',
  'lToe',
  'rHip',
  'rKnee',
  'rAnkle',
  'rToe',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Skeleton = Record<Joint, Vector3> & { lPalm: Palm; rPalm: Palm };

export const BONES: readonly [Joint, Joint][] = [
  ['pelvis', 'waist'],
  ['waist', 'chest'],
  ['chest', 'neck'],
  ['neck', 'head'],
  ['head', 'headFront'],
  ['lShoulder', 'rShoulder'],
  ['lShoulder', 'lElbow'],
  ['lElbow', 'lWrist'],
  ['lWrist', 'lHand'],
  ['rShoulder', 'rElbow'],
  ['rElbow', 'rWrist'],
  ['rWrist', 'rHand'],
  ['lHip', 'rHip'],
  ['lHip', 'lKnee'],
  ['lKnee', 'lAnkle'],
  ['lAnkle', 'lToe'],
  ['rHip', 'rKnee'],
  ['rKnee', 'rAnkle'],
  ['rAnkle', 'rToe'],
];

export interface Proportions {
  thigh: number;
  shin: number;
  ankle: number;
  foot: number;
  hipHalf: number;
  torso: number;
  neck: number;
  head: number;
  shoulderHalf: number;
  upperArm: number;
  /** Elbow to wrist, excluding the palm. */
  forearm: number;
  /** Upper-body lean back, radians. Negative for forward poise. */
  lean: number;
  /** Constant sideways inclination to the dancer's left, radians. */
  leftTilt: number;
}

export const MAN: Proportions = {
  thigh: 0.47,
  shin: 0.45,
  ankle: 0.08,
  foot: 0.2,
  hipHalf: 0.09,
  torso: 0.44,
  neck: 0.126,
  head: 0.13,
  shoulderHalf: 0.2,
  upperArm: 0.315,
  forearm: 0.264,
  lean: 0.055,
  leftTilt: 0,
};

export const LADY: Proportions = {
  thigh: 0.44,
  shin: 0.42,
  ankle: 0.102,
  foot: 0.18,
  hipHalf: 0.085,
  torso: 0.48,
  neck: 0.11,
  head: 0.12,
  shoulderHalf: 0.17,
  upperArm: 0.30,
  forearm: 0.26,
  lean: 0.66,
  leftTilt: 0.135,
};

export const TOE_HEIGHT = 0.026;
const UP = new Vector3(0, 1, 0);
export const toWorld = (p: Vec2, height = 0): Vector3 => new Vector3(p.x, height, -p.y);
const forwardOf = (heading: number): Vector3 => new Vector3(Math.cos(heading), 0, -Math.sin(heading));
const leftOf = (heading: number): Vector3 => new Vector3(-Math.sin(heading), 0, -Math.cos(heading));

/**
 * Two-bone IK: places the middle joint so `root -> mid -> end` reaches towards
 * `target`, bending towards `pole`. Returns [mid, end].
 */
export function twoBone(root: Vector3, target: Vector3, a: number, b: number, pole: Vector3): [Vector3, Vector3] {
  const toTarget = target.clone().sub(root);
  const d = clamp(toTarget.length(), Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const axis = toTarget.normalize();
  const cosA = (a * a + d * d - b * b) / (2 * a * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const bend = pole.clone().sub(root);
  bend.sub(axis.clone().multiplyScalar(bend.dot(axis)));
  if (bend.lengthSq() < 1e-8) bend.copy(new Vector3(0, 0, 1).cross(axis));
  bend.normalize();
  const mid = root.clone().add(axis.clone().multiplyScalar(a * cosA)).add(bend.multiplyScalar(a * sinA));
  const end = root.clone().add(axis.multiplyScalar(d));
  return [mid, end];
}

interface Core {
  pelvis: Vector3;
  waist: Vector3;
  chest: Vector3;
  neck: Vector3;
  head: Vector3;
  headFront: Vector3;
  lShoulder: Vector3;
  rShoulder: Vector3;
  lHip: Vector3;
  rHip: Vector3;
  lKnee: Vector3;
  rKnee: Vector3;
  lAnkle: Vector3;
  rAnkle: Vector3;
  lToe: Vector3;
  rToe: Vector3;
  left: Vector3;
}

// Rotate a rigid foot about the toe on rise and about the heel on a
// forward lead. Keep the toe on the floor through the trailing heel release.
function footTargets(hip: Vector3, foot: FootState, p: Proportions, rise: number) {
  const forward = forwardOf(foot.heading);
  const base = toWorld(foot.pos, p.ankle + foot.lift);
  const drop = p.ankle - TOE_HEIGHT;
  const length = Math.hypot(p.foot, drop);
  const flat = Math.atan2(drop, p.foot);
  // Convert knee flexion into a reach limit before solving for the
  // ankle. A fixed full extension makes both knees lock on wide turns.
  // Leave a little flexion at heel contact, less at the crest.
  const bend = 0.21 - 0.13 * rise + 0.36 * foot.bend;
  const leg = Math.sqrt(p.thigh ** 2 + p.shin ** 2 + 2 * p.thigh * p.shin * Math.cos(bend));
  // A folding free leg peels the heel. A supporting foot stays flat
  // while its knee absorbs the weight.
  const pitch = flat + Math.max(0, rise - .02) * .47 + foot.pitch * (1 - rise) + (foot.swing > 0 ? foot.bend * 0.13 : 0);
  const toe = base.clone().addScaledVector(forward, p.foot);
  toe.y = TOE_HEIGHT + foot.lift;
  const ankle = base.clone();
  // The ankle moves on a circle around the toe. Intersect it with
  // the leg's reach, taking the smallest heel release that fits.
  const delta = hip.clone().sub(toe);
  const back = -delta.dot(forward);
  const projection = Math.hypot(back, delta.y);
  const cosine = (delta.lengthSq() + length ** 2 - leg ** 2) / (2 * length * projection);
  // Ease into full reach. The arccosine is infinitely steep at one, so
  // clamping there makes the heel jump as a long stride runs out of leg.
  const eased = cosine < .9 ? Math.max(-1, cosine) : .9 + .1 * Math.tanh((cosine - .9) / .1);
  const required = Math.atan2(delta.y, back) - Math.acos(eased);
  // Blend into the release before hitting the reach limit, avoiding
  // an abrupt change in knee velocity as the heel leaves the floor.
  const clearance = lerp(0.41, 0.19, rise);
  const blend = Math.max(0, clearance - Math.abs(required - pitch));
  // A heel lead can't gain reach by rolling up onto the toe.
  const roll = 1 - (1 - rise) * smoothstep((back - .36) / .35);
  const release = pitch + roll * (Math.max(0, required - pitch) + blend ** 2 / (4 * clearance));
  const angle = release < .84 ? release : .84 + .12 * Math.tanh((release - .84) / .12);
  if (angle < flat) {
    toe.copy(base).addScaledVector(forward, length * Math.cos(angle));
    toe.y -= length * Math.sin(angle);
  } else {
    ankle.copy(toe).addScaledVector(forward, -length * Math.cos(angle));
    ankle.y += length * Math.sin(angle);
  }
  // Retain a narrow transition at contact. Switching abruptly from
  // a swinging leg to full reach would snap the knee straight.
  const horizontal = hip.clone().sub(ankle).setY(0);
  const reach = Math.sqrt(Math.max(0, leg * leg - (hip.y - ankle.y) ** 2));
  const excess = horizontal.length() - reach;
  const ease = Math.hypot(.048, foot.swing * .27);
  if (excess > -ease) {
    const correction = excess >= ease ? excess : (excess + ease) ** 2 / (4 * ease);
    horizontal.setLength(correction);
    ankle.add(horizontal);
    toe.add(horizontal);
  }
  return { forward, ankle, toe };
}

// The stride comes from the knees. Lower the hips until both legs,
// at a fixed share of their length, span the drive with the hips centred.
const REACH = 0.975;
/** How readily a weight-bearing foot gives way to the partner's, against one in the air. */
const PLANTED_MOBILITY = 0.2;
export function lowering(stride: number, leg: number): number {
  const half = Math.min(stride / (2 * leg), REACH * 0.9);
  return Math.max(0.08, 0.946 - Math.sqrt(REACH ** 2 - half ** 2));
}

interface FootTarget {
  forward: Vector3;
  ankle: Vector3;
  toe: Vector3;
  /** How freely the foot can give way: low when it bears weight. */
  mobility: number;
}

interface Stance {
  pelvis: Vector3;
  /** Across the hips to the dancer's left. */
  left: Vector3;
  lHip: Vector3;
  rHip: Vector3;
  L: FootTarget;
  R: FootTarget;
}

/** The hips and where each foot will be placed, before the legs are solved. */
function stance(f: DancerFrame, p: Proportions, travel: Vector3): Stance {
  const hipLeft = leftOf(f.body.heading);
  const leg = p.thigh + p.shin;
  const extension = 0.946 + 0.06 * f.rise - lowering(f.stride, leg) * f.compression;
  const pelvis = toWorld(f.body.pos, p.ankle + leg * extension + 0.076 * f.rise).add(travel);
  const lHip = pelvis.clone().addScaledVector(hipLeft, p.hipHalf);
  const rHip = pelvis.clone().addScaledVector(hipLeft, -p.hipHalf);
  const target = (hip: Vector3, foot: FootState) => ({ ...footTargets(hip, foot, p, f.rise), mobility: PLANTED_MOBILITY + foot.swing ** 2 });
  return { pelvis, left: hipLeft, lHip, rHip, L: target(lHip, f.feet.L), R: target(rHip, f.feet.R) };
}

function core(f: DancerFrame, p: Proportions, st: Stance, leader?: Core): Core {
  const hipLeft = leftOf(f.body.heading);
  const heading = f.body.heading + f.twist;
  const forward = forwardOf(heading);
  const left = leftOf(heading);
  const { pelvis, lHip, rHip } = st;
  const legIK = (hip: Vector3, { forward, ankle, toe }: FootTarget): [Vector3, Vector3, Vector3] => {
    // Let the foot swivel ahead of the knee. Guide the passing knee
    // under its own hip so the partners have room to bend past each other.
    const sideways = ankle.clone().sub(hip).dot(hipLeft);
    const direction = forward.clone().lerp(forwardOf(f.body.heading), 0.9);
    const pole = hip.clone().add(direction).addScaledVector(hipLeft, -0.48 * Math.tanh(sideways / 0.16));
    // Shoe separation can put the ankle just beyond reach. Ease the
    // last few millimetres so a straightening knee never locks.
    const limit = p.thigh + p.shin - .001;
    const reach = ankle.distanceTo(hip);
    const target = ankle.clone();
    if (reach > limit - .005) {
      const length = limit - .005 * Math.exp((limit - .005 - reach) / .005);
      target.lerp(hip, 1 - length / reach);
    }
    const [knee, reached] = twoBone(hip, target, p.thigh, p.shin, pole);
    return [knee, reached, toe.clone().add(reached).sub(ankle)];
  };
  const [lKnee, lAnkle, lToe] = legIK(lHip, st.L);
  const [rKnee, rAnkle, rToe] = legIK(rHip, st.R);

  const shoulderRoll = f.sway * 0.43;
  const sway = shoulderRoll + p.leftTilt;
  // Lift from the ribcage as the feet rise so the neck can remain neutral.
  const lean = leader ? p.lean - .10 * f.rise + .14 * f.sway ** 2 * (1 - f.rise) : p.lean;
  const vertical = UP.clone().multiplyScalar(Math.cos(sway)).addScaledVector(left, Math.sin(sway));
  const incline = (angle: number) => vertical.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward, -Math.sin(angle));
  const spine = incline(lean);
  // Keep the man's waist over his hips. Open the chest above the waist
  // and carry the neck in the same line through lowering and rise.
  const waist = pelvis.clone().addScaledVector(vertical, WAIST_HEIGHT);
  if (leader) {
    // Keep the follower's waist against the leader at her own height.
    // The open shape begins above this point, leaving both foot tracks intact.
    const axis = leader.waist.clone().sub(leader.pelvis).normalize();
    const closed = 1 - f.promenade;
    const front = leader.left.clone().cross(axis).normalize();
    const contact = leader.pelvis.clone().addScaledVector(axis, (pelvis.y + WAIST_HEIGHT - leader.pelvis.y) / axis.y);
    const outward = pelvis.clone().sub(leader.pelvis).setY(0).setLength(.198);
    outward.lerp(front.clone().multiplyScalar(.201).addScaledVector(leader.left, -.074), closed);
    waist.copy(contact).add(outward).setY(pelvis.y + WAIST_HEIGHT);
    const extension = axis.clone().multiplyScalar(Math.cos(lean))
      .addScaledVector(front, .76 * Math.sin(lean)).addScaledVector(leader.left, -.65 * Math.sin(lean));
    extension.y = lerp(extension.y, spine.y, .6);
    spine.lerp(extension, closed).normalize();
  }
  const chest = waist.clone().addScaledVector(spine, p.torso - WAIST_HEIGHT);
  // Continue the ribcage axis through the neck and crown.
  const neck = chest.clone().addScaledVector(spine, p.neck);
  const head = neck.clone().addScaledVector(spine, p.head);
  // The frame follows the shared sway. Keep her extra leftward stretch
  // in the spine and neck so her supporting shoulder stays over his arm.
  left.multiplyScalar(Math.cos(shoulderRoll)).addScaledVector(UP, -Math.sin(shoulderRoll));
  if (leader) {
    const axis = leader.waist.clone().sub(leader.pelvis);
    const toLeader = leader.chest.clone().sub(chest);
    left.lerp(axis.cross(toLeader).normalize(), .5 * (1 - f.promenade)).normalize();
  }
  // Turn toward her left about the spine, preserving the long neck line.
  const sight = leader
    ? left.clone().cross(spine).normalize().applyAxisAngle(spine, .42 + .12 * f.sway + .12 * Math.tanh(f.twist))
    : forwardOf(heading + .46).setY(.12).normalize();
  const headFront = head.clone().addScaledVector(sight, .12);
  const lShoulder = chest.clone().addScaledVector(left, p.shoulderHalf);
  const rShoulder = chest.clone().addScaledVector(left, -p.shoulderHalf);
  return { pelvis, waist, chest, neck, head, headFront, lShoulder, rShoulder, lHip, rHip, lKnee, rKnee, lAnkle, rAnkle, lToe, rToe, left };
}

export interface CouplePose {
  man: Skeleton;
  lady: Skeleton;
  event: StepEvent;
  manBody: Body;
  /** Progress through the current step, 0..1. */
  u: number;
}

// Half widths of the shoes and the gap to keep between partners' shoes.
const FOOT_CLEARANCE = 0.046 + 0.037 + 0.005;
const YIELD_SOFTNESS = 0.02;
/** Shoes closer than this are treated as crossing, and push apart less. */
const CROSSING = 0.088;

function closestOnSegments(p1: Vec2, q1: Vec2, p2: Vec2, q2: Vec2): [Vec2, Vec2] {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = d1.x * d1.x + d1.y * d1.y, e = d2.x * d2.x + d2.y * d2.y;
  const b = d1.x * d2.x + d1.y * d2.y, c = d1.x * r.x + d1.y * r.y, f = d2.x * r.x + d2.y * r.y;
  const denom = a * e - b * b;
  let s = denom > 1e-9 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
  let t = (b * s + f) / e;
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1);
    s = clamp((b * t - c) / a, 0, 1);
  }
  return [add(p1, scale(d1, s)), add(p2, scale(d2, t))];
}

/**
 * Partners' toes overlap fore and aft in closed hold, so passing feet must
 * give way, as dancers' feet do. Push overlapping shoes apart, mostly moving
 * whichever foot is in the air, and the lady's more than the man's. Two shoes
 * that cross have no direction to separate in, and it reverses as they slide
 * across each other, so the push fades out as they meet rather than snap.
 */
function separateFeet(man: Stance, lady: Stance) {
  const flat = (v: Vector3): Vec2 => ({ x: v.x, y: v.z });
  const shoe = (t: FootTarget): [Vec2, Vec2] => {
    const along = t.toe.clone().sub(t.ankle).setY(0).normalize();
    return [flat(t.ankle.clone().addScaledVector(along, -0.05)), flat(t.toe.clone().addScaledVector(along, 0.033))];
  };
  const move = (t: FootTarget, by: Vec2) => {
    t.ankle.x += by.x;
    t.ankle.z += by.y;
    t.toe.x += by.x;
    t.toe.z += by.y;
  };
  for (const mf of [man.L, man.R]) {
    for (const lf of [lady.L, lady.R]) {
      const [a, b] = closestOnSegments(...shoe(mf), ...shoe(lf));
      const apart = sub(b, a);
      const d = Math.hypot(apart.x, apart.y);
      const deficit = FOOT_CLEARANCE - d;
      if (deficit <= -YIELD_SOFTNESS || d < 1e-6) continue;
      const soft = deficit >= YIELD_SOFTNESS ? deficit : (deficit + YIELD_SOFTNESS) ** 2 / (4 * YIELD_SOFTNESS);
      // Keep planted shoes anchored. Reapplying this correction amplifies
      // tiny changes near a crossing into a sudden reversal of the knees.
      const free = Math.max(mf.mobility, lf.mobility) - PLANTED_MOBILITY;
      const push = (soft * smoothstep(d / CROSSING) * smoothstep(free / 0.25)) / d;
      const share = (2 * lf.mobility) / (mf.mobility + 2 * lf.mobility);
      move(lf, scale(apart, push * share));
      move(mf, scale(apart, -push * (1 - share)));
    }
  }
}

// Look along the shared promenade step, including during the whisk
// into it and the turn out. A crossing foot can move against this line.
function promenadeDirection(timeline: Timeline, i: number, heading: number) {
  const step = [timeline.events[i], timeline.events[i + 1], timeline.events[i - 1], timeline.events[i - 2]]
    .find(e => e?.positionFrom === 'promenade' && e.positionTo === 'promenade');
  if (step) {
    const travel = add(sub(step.man.bodyTo.pos, step.man.bodyFrom.pos),
      sub(step.lady.bodyTo.pos, step.lady.bodyFrom.pos));
    if (Math.hypot(travel.x, travel.y) > .001) return toWorld(travel).normalize();
  }
  // A standalone figure can end in promenade before the next drive.
  return forwardOf(heading + EIGHTH);
}

export function poseCouple(timeline: Timeline, t: number): CouplePose | undefined {
  const i = eventAt(timeline, t);
  if (i < 0) return undefined;
  const ev = timeline.events[i]!;
  const u = clamp((t - ev.t0) / (ev.t1 - ev.t0), 0, 1);
  const f = frames(timeline, i, u);
  // Carry both hips into the sway before solving the legs against the floor,
  // so the line inclines from the feet instead of bending at the waist.
  const travel = leftOf(f.man.body.heading + f.man.twist).multiplyScalar(.1 * f.man.sway);
  const manStance = stance(f.man, MAN, travel);
  const ladyStance = stance(f.lady, LADY, travel);
  separateFeet(manStance, ladyStance);
  const m = core(f.man, MAN, manStance);
  const l = core(f.lady, LADY, ladyStance, m);

  if (f.man.promenade > 0) {
    const direction = promenadeDirection(timeline, i, f.man.body.heading).setY(.12).normalize();
    // Interpolate pitch and yaw separately to avoid tipping the head back when
    // the two lines of sight are nearly opposite.
    for (const dancer of [m, l]) {
      const gaze = dancer.headFront.clone().sub(dancer.head).normalize();
      const pitch = lerp(Math.asin(gaze.y), Math.asin(direction.y), f.man.promenade);
      let yaw = Math.atan2(gaze.z * direction.x - gaze.x * direction.z,
        gaze.x * direction.x + gaze.z * direction.z);
      // Always turn her face through the front. Release the promenade
      // gaze earlier as she crosses his front in a wing.
      if (dancer === l && yaw > 0) yaw -= 2 * Math.PI;
      const turn = ev.positionTo === 'wing' ? f.man.promenade ** 2 : f.man.promenade;
      gaze.setY(0).setLength(Math.cos(pitch)).applyAxisAngle(UP, yaw * turn).setY(Math.sin(pitch));
      dancer.headFront.copy(dancer.head).addScaledVector(gaze, .12);
    }
  }

  const arms = hold(m, l, MAN, LADY);
  return {
    man: { ...m, ...arms.man },
    lady: { ...l, ...arms.lady },
    event: ev,
    manBody: f.man.body,
    u,
  };
}

/** The couple's centre on the floor and the man's facing, for cameras. */
export function coupleFrame(pose: CouplePose): { centre: Vector3; heading: number } {
  const centre = pose.man.pelvis.clone().lerp(pose.lady.pelvis, 0.5).setY(0);
  return { centre, heading: pose.manBody.heading };
}

