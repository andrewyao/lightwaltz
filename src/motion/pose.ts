/**
 * Poses both dancers at a beat of the timeline. Positions are in Three.js
 * world space: y is up, floor x is model x, floor z is minus model y.
 */
import { Quaternion, Vector3 } from 'three';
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
  'lHand',
  'rShoulder',
  'rElbow',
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
export type Skeleton = Record<Joint, Vector3>;

export const BONES: readonly [Joint, Joint][] = [
  ['pelvis', 'waist'],
  ['waist', 'chest'],
  ['chest', 'neck'],
  ['neck', 'head'],
  ['head', 'headFront'],
  ['lShoulder', 'rShoulder'],
  ['lShoulder', 'lElbow'],
  ['lElbow', 'lHand'],
  ['rShoulder', 'rElbow'],
  ['rElbow', 'rHand'],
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
  forearm: number;
  /** Upper-body lean back, radians. Negative for forward poise. */
  lean: number;
  /** Constant sideways inclination to the dancer's left, radians. */
  leftTilt: number;
  /** Head turned to the dancer's left, radians. */
}

/** Opening angles of the leader’s frame before fitting the cuffs. */
export const LEFT_ELBOW = (116 * Math.PI) / 180;
export const RIGHT_ELBOW = (110 * Math.PI) / 180;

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
  forearm: 0.345,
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
  neck: 0.1,
  head: 0.12,
  shoulderHalf: 0.17,
  upperArm: 0.30,
  forearm: 0.315,
  lean: 0.57,
  leftTilt: 0.135,
};

export const WAIST_HEIGHT = 0.14;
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
  // At the top of the rise the legs are straight.
  const bend = 0.32 - 0.24 * rise + 0.36 * foot.bend;
  const leg = Math.sqrt(p.thigh ** 2 + p.shin ** 2 + 2 * p.thigh * p.shin * Math.cos(bend));
  // A folding free leg peels the heel. A supporting foot stays flat
  // while its knee absorbs the weight.
  const pitch = flat + rise * 0.46 + foot.pitch * (1 - rise) + (foot.swing > 0 ? foot.bend * 0.13 : 0);
  const toe = base.clone().addScaledVector(forward, p.foot);
  toe.y = TOE_HEIGHT + foot.lift;
  const ankle = base.clone();
  // The ankle moves on a circle around the toe. Intersect it with
  // the leg's reach, taking the smallest heel release that fits.
  const delta = hip.clone().sub(toe);
  const back = -delta.dot(forward);
  const projection = Math.hypot(back, delta.y);
  const cosine = (delta.lengthSq() + length ** 2 - leg ** 2) / (2 * length * projection);
  const required = Math.atan2(delta.y, back) - Math.acos(clamp(cosine, -1, 1));
  // Blend into the release before hitting the reach limit, avoiding
  // an abrupt change in knee velocity as the heel leaves the floor.
  const clearance = lerp(0.48, 0.19, rise);
  const blend = Math.max(0, clearance - Math.abs(required - pitch));
  const angle = Math.min(1.04, Math.max(required, pitch) + blend ** 2 / (4 * clearance));
  if (angle < flat) {
    toe.copy(base).addScaledVector(forward, length * Math.cos(angle));
    toe.y -= length * Math.sin(angle);
  } else {
    ankle.copy(toe).addScaledVector(forward, -length * Math.cos(angle));
    ankle.y += length * Math.sin(angle);
  }
  // Ease the free leg into its reach limit during a wide swing.
  // At contact, correct only if the ankle would be out of reach.
  const horizontal = hip.clone().sub(ankle).setY(0);
  const reach = Math.sqrt(Math.max(0, leg * leg - (hip.y - ankle.y) ** 2));
  const excess = horizontal.length() - reach;
  const ease = foot.swing * 0.28;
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
const REACH = 0.93;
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
    // A foot that gave way to the partner may end just out of reach.
    const [knee, reached] = twoBone(hip, ankle, p.thigh, p.shin, pole);
    return [knee, reached, toe.clone().add(reached).sub(ankle)];
  };
  const [lKnee, lAnkle, lToe] = legIK(lHip, st.L);
  const [rKnee, rAnkle, rToe] = legIK(rHip, st.R);

  const shoulderRoll = f.sway * 0.37;
  const sway = shoulderRoll + p.leftTilt;
  // Lift from the ribcage as the feet rise so the neck can remain neutral.
  const lean = leader ? p.lean * (1 - .13 * f.rise) : p.lean;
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
      .addScaledVector(front, .79 * Math.sin(lean)).addScaledVector(leader.left, -.613 * Math.sin(lean));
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
    left.lerp(axis.cross(toLeader).normalize(), 1 - f.promenade).normalize();
  }
  // Turn toward her left about the spine, preserving the long neck line.
  const sight = leader
    ? left.clone().cross(spine).normalize().applyAxisAngle(spine, Math.PI / 12)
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
const CROSSING = 0.06;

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

// Palm axes and wrist origins in the moving ballroom frame. The shared
// hand joint marks the clasp, while the sleeve meshes end at the wrists.
export function joinedHands(leader: Pick<Skeleton, 'lHand' | 'lElbow' | 'lShoulder' | 'rShoulder' | 'chest' | 'pelvis'>) {
  const up = leader.chest.clone().sub(leader.pelvis).normalize();
  const left = leader.lShoulder.clone().sub(leader.rShoulder).normalize();
  const forward = left.clone().cross(up).normalize();
  const forearm = leader.lHand.clone().sub(leader.lElbow).normalize();
  // Keep the actual cuff on the 116 degree forearm ray. Build the
  // clasp from the leader's wrist out to the two meeting palms.
  const his = leader.lHand.clone().addScaledVector(forearm, -.081);
  const front = forward.multiplyScalar(.25).addScaledVector(left, -.94).normalize();
  const fingers = forearm.clone().addScaledVector(front, -forearm.dot(front)).normalize();
  const rise = fingers.clone().applyAxisAngle(front, .81);
  const hers = his.clone().addScaledVector(fingers, .058).addScaledVector(front, .072).addScaledVector(rise, -.052);
  return { his, hers, front, rise: rise.addScaledVector(front, -.48).normalize(), palm: fingers.addScaledVector(front, .08).normalize() };
}

// The possible elbow positions form a circle about the shoulder–wrist axis.
// Select its outward arc at a gentle lift above her shoulder.
function followerElbow(shoulder: Vector3, wrist: Vector3, height: number, pole: Vector3, lower: number) {
  const axis = wrist.clone().sub(shoulder);
  const reach = axis.length();
  axis.normalize();
  const upper = LADY.upperArm;
  const along = clamp((reach * reach + upper * upper - lower * lower) / (2 * reach), 0, upper);
  const centre = shoulder.clone().addScaledVector(axis, along);
  const radius = Math.sqrt(Math.max(0, upper * upper - along * along));
  const vertical = UP.clone().addScaledVector(axis, -axis.y).normalize();
  const outward = axis.clone().cross(vertical);
  if (outward.dot(pole) < 0) outward.negate();
  const lift = clamp((height - centre.y) / Math.max(.001, vertical.y), -radius, radius);
  return centre.addScaledVector(vertical, lift).addScaledVector(outward, Math.sqrt(Math.max(0, radius * radius - lift * lift)));
}

// Look along the shared promenade step, including during the whisk
// into it and the turn out. A crossing foot can move against this line.
function promenadeDirection(timeline: Timeline, i: number, heading: number) {
  const step = [timeline.events[i], timeline.events[i + 1], timeline.events[i - 1]]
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
  // Carry both hips into the sway before solving the legs against the floor.
  const travel = leftOf(f.man.body.heading + f.man.twist).multiplyScalar(.035 * f.man.sway);
  const manStance = stance(f.man, MAN, travel);
  const ladyStance = stance(f.lady, LADY, travel);
  separateFeet(manStance, ladyStance);
  const m = core(f.man, MAN, manStance);
  const l = core(f.lady, LADY, ladyStance, m);

  if (f.man.promenade > 0) {
    const direction = promenadeDirection(timeline, i, f.man.body.heading).setY(.12).normalize();
    // Interpolate the angle so a large turn does not snap halfway.
    const rotation = new Quaternion();
    for (const dancer of [m, l]) {
      const gaze = dancer.headFront.clone().sub(dancer.head).normalize();
      rotation.setFromUnitVectors(gaze, direction).slerp(new Quaternion(), 1 - f.man.promenade);
      dancer.headFront.copy(dancer.head).addScaledVector(gaze.applyQuaternion(rotation), .12);
    }
  }

  // Fixed arm vectors in the leader's chest frame. Resolve each forearm
  // in its bend plane so the frame follows the shared sway.
  const up = m.chest.clone().sub(m.pelvis).normalize();
  const front = m.left.clone().cross(up).normalize();
  const local = (x: number, y: number, z: number) =>
    m.left.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(front, z);
  // Keep both elbows just under the shoulder line, including during sway.
  const elbowDrop = 0.012;
  // `angle` is the inside angle of the elbow.
  const frameArm = (shoulder: Vector3, side: 1 | -1, forward: number, lower: Vector3, angle: number) => {
    const width = Math.sqrt(MAN.upperArm ** 2 - elbowDrop ** 2 - forward ** 2);
    const upper = local(side * width, -elbowDrop, forward).normalize();
    lower.addScaledVector(upper, -upper.dot(lower)).normalize();
    lower.multiplyScalar(Math.sin(angle)).addScaledVector(upper, -Math.cos(angle)).setLength(MAN.forearm);
    const elbow = shoulder.clone().addScaledVector(upper, MAN.upperArm);
    return [elbow, elbow.clone().add(lower)] as const;
  };
  const [mlElbow, mlHand] = frameArm(m.lShoulder, 1, 0.155, local(-0.06, 0.32, 0.29), LEFT_ELBOW);
  const [mrElbow, mrHand] = frameArm(m.rShoulder, -1, 0.12, local(0.24, -0.245, 0.18), RIGHT_ELBOW);
  const grip = joinedHands({ ...m, lHand: mlHand, lElbow: mlElbow });
  const lift = Math.max(mlElbow.y + .045, Math.min(l.rShoulder.y + .035, grip.hers.y - .085));
  const lrElbow = followerElbow(l.rShoulder, grip.hers, lift, front, LADY.forearm - .055);
  const lrHand = mlHand.clone();
  const onArm = m.rShoulder.clone().lerp(mrElbow, 0.425).addScaledVector(up, 0.078);
  // Keep the supporting upper arm level, lifting only far enough to
  // clear his sleeve when the couple sways toward his right.
  const llHand = onArm;
  const level = Math.max(l.lShoulder.y, mrElbow.y + .055);
  const llElbow = followerElbow(l.lShoulder, llHand, level, m.left.clone().negate(), LADY.forearm);

  const skeleton = (c: Core, le: Vector3, lh: Vector3, re: Vector3, rh: Vector3): Skeleton => ({
    pelvis: c.pelvis,
    waist: c.waist,
    chest: c.chest,
    neck: c.neck,
    head: c.head,
    headFront: c.headFront,
    lShoulder: c.lShoulder,
    lElbow: le,
    lHand: lh,
    rShoulder: c.rShoulder,
    rElbow: re,
    rHand: rh,
    lHip: c.lHip,
    lKnee: c.lKnee,
    lAnkle: c.lAnkle,
    lToe: c.lToe,
    rHip: c.rHip,
    rKnee: c.rKnee,
    rAnkle: c.rAnkle,
    rToe: c.rToe,
  });

  return {
    man: skeleton(m, mlElbow, mlHand, mrElbow, mrHand),
    lady: skeleton(l, llElbow, llHand, lrElbow, lrHand),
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

