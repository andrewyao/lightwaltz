/**
 * Poses both dancers at a beat of the timeline. Positions are in Three.js
 * world space: y is up, floor x is model x, floor z is minus model y.
 */
import { hold, type Palm } from './hold';
import { CLAVICLE_ROOT, WAIST_HEIGHT } from './torso';
import { Vector3 } from 'three';
import { eventAt, type StepEvent, type Timeline } from './choreography';
import type { Foot } from '../model/types';
import { add, clamp, dir, dist, EIGHTH, len, lerp, lerp2, scale, smoothstep, sub, wrapAngle, type Body, type Vec2 } from './geometry';
import { frames, glide, standing, transferBeat, type DancerFrame, type FootState } from './swing';

export const JOINTS = [
  'pelvis',
  'waist',
  'chest',
  'neck',
  'head',
  'headFront',
  'lClavicle',
  'lShoulder',
  'lElbow',
  'lWrist',
  'lHand',
  'rClavicle',
  'rShoulder',
  'rElbow',
  'rWrist',
  'rHand',
  'lHip',
  'lKnee',
  'lAnkle',
  'lBall',
  'lToe',
  'rHip',
  'rKnee',
  'rAnkle',
  'rBall',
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
  ['lClavicle', 'rClavicle'],
  ['lClavicle', 'lShoulder'],
  ['rClavicle', 'rShoulder'],
  ['lShoulder', 'lElbow'],
  ['lElbow', 'lWrist'],
  ['lWrist', 'lHand'],
  ['rShoulder', 'rElbow'],
  ['rElbow', 'rWrist'],
  ['rWrist', 'rHand'],
  ['lHip', 'rHip'],
  ['lHip', 'lKnee'],
  ['lKnee', 'lAnkle'],
  ['lAnkle', 'lBall'],
  ['lBall', 'lToe'],
  ['rHip', 'rKnee'],
  ['rKnee', 'rAnkle'],
  ['rAnkle', 'rBall'],
  ['rBall', 'rToe'],
];

export interface Proportions {
  thigh: number;
  shin: number;
  ankle: number;
  /** Ankle to toe joint, along the floor. */
  foot: number;
  heelRadius: number;
  hipHalf: number;
  torso: number;
  neck: number;
  head: number;
  shoulderHalf: number;
  upperArm: number;
  /** Elbow to wrist, excluding the palm. */
  forearm: number;
  /** Ribcage lean back, radians. Negative for forward poise. */
  lean: number;
  /** How far back the neck and head are carried, radians. */
  poise: number;
  /** Constant sideways inclination to the dancer's left, radians. */
  leftTilt: number;
}

export const MAN: Proportions = {
  thigh: 0.47,
  shin: 0.45,
  ankle: 0.08,
  foot: 0.2,
  heelRadius: .034,
  hipHalf: 0.09,
  torso: 0.44,
  neck: 0.126,
  head: 0.13,
  shoulderHalf: 0.2,
  upperArm: 0.315,
  forearm: 0.264,
  lean: 0.055,
  poise: 0.055,
  leftTilt: 0,
};

export const LADY: Proportions = {
  thigh: 0.44,
  shin: 0.42,
  ankle: 0.102,
  foot: 0.18,
  heelRadius: .009,
  hipHalf: 0.085,
  torso: 0.48,
  neck: 0.11,
  head: 0.12,
  shoulderHalf: 0.17,
  upperArm: 0.30,
  forearm: 0.26,
  lean: 0.28,
  poise: 0.88,
  leftTilt: 0.08,
};

export const TOE_HEIGHT = 0.026;
/** From the ball, where the shoe bends, to the toe joint. */
export const FOREFOOT = .04;
export const HEEL_OFFSET = .009;
export const HEEL_CAP = .0005;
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

/** The steepest the rear foot stands over the ball, in radians: it eases from `from` toward `from + over`. */
const BEND = { from: 1.15, over: .2 };

interface Core {
  pelvis: Vector3;
  waist: Vector3;
  chest: Vector3;
  neck: Vector3;
  head: Vector3;
  headFront: Vector3;
  lClavicle: Vector3;
  rClavicle: Vector3;
  lHip: Vector3;
  rHip: Vector3;
  lKnee: Vector3;
  rKnee: Vector3;
  lAnkle: Vector3;
  rAnkle: Vector3;
  lBall: Vector3;
  rBall: Vector3;
  lToe: Vector3;
  rToe: Vector3;
  left: Vector3;
}

// Bend the shoe at the ball on rise, with the forefoot flat on the floor.
// On a forward lead, tilt the whole shoe about the heel.
function footTargets(hip: Vector3, foot: FootState, p: Proportions, rise: number) {
  const forward = forwardOf(foot.heading);
  const base = toWorld(foot.pos, p.ankle);
  const drop = p.ankle - TOE_HEIGHT;
  const rear = p.foot - FOREFOOT;
  const length = Math.hypot(rear, drop);
  const flat = Math.atan2(drop, rear);
  // Convert knee flexion into a reach limit before solving for the
  // ankle. A fixed full extension makes both knees lock on wide turns.
  // Leave a little flexion at heel contact, less at the crest.
  const bend = 0.21 - 0.13 * rise + 0.36 * foot.bend;
  const leg = Math.sqrt(p.thigh ** 2 + p.shin ** 2 + 2 * p.thigh * p.shin * Math.cos(bend));
  // A folding free leg peels the heel. A supporting foot stays flat
  // while its knee absorbs the weight.
  const pitch = flat + Math.max(0, rise - .02) * .48 + foot.pitch * (1 - rise) + (foot.swing > 0 ? foot.bend * 0.13 : 0);
  const toe = base.clone().addScaledVector(forward, p.foot);
  toe.y = TOE_HEIGHT;
  const ball = toe.clone().addScaledVector(forward, -FOREFOOT);
  const ankle = base.clone();
  // The ankle moves on a circle around the ball. Intersect it with
  // the leg's reach, taking the smallest heel release that fits.
  const delta = hip.clone().sub(ball);
  const back = -delta.dot(forward);
  const projection = Math.hypot(back, delta.y);
  const cosine = (delta.lengthSq() + length ** 2 - leg ** 2) / (2 * length * projection);
  // Ease into full reach. The arccosine is infinitely steep at one, so
  // clamping there makes the heel jump as a long stride runs out of leg.
  const eased = cosine < .9 ? Math.max(-1, cosine) : .9 + .1 * Math.tanh((cosine - .9) / .1);
  const required = Math.atan2(delta.y, back) - Math.acos(eased);
  // Blend into the release before hitting the reach limit, avoiding
  // an abrupt change in knee velocity as the heel leaves the floor.
  const clearance = lerp(0.41, 0.19, rise) - .08 * smoothstep(foot.pitch / .09);
  const blend = Math.max(0, clearance - Math.abs(required - pitch));
  // A heel lead can't gain reach by rolling up onto the toe.
  // Its stride may run diagonally to the shoe, as in promenade.
  const roll = 1 - (1 - rise) * Math.max(smoothstep((back - .36) / .35), smoothstep(-foot.pitch / .09));
  const release = pitch + roll * (Math.max(0, required - pitch) + blend ** 2 / (4 * clearance));
  const angle = release < BEND.from ? release : BEND.from + BEND.over * Math.tanh((release - BEND.from) / BEND.over);
  if (angle < flat) {
    ball.copy(base).addScaledVector(forward, length * Math.cos(angle));
    ball.y -= length * Math.sin(angle);
    toe.copy(ball).addScaledVector(forward, FOREFOOT * Math.cos(flat - angle));
    toe.y += FOREFOOT * Math.sin(flat - angle);
  } else {
    ankle.copy(ball).addScaledVector(forward, -length * Math.cos(angle));
    ankle.y += length * Math.sin(angle);
  }
  // Keep the heel edge on the floor through a heel lead and into flat
  // contact. The heel cap extends half a millimetre below the sole.
  const tilt = flat - angle;
  const heel = HEEL_OFFSET + Math.sign(tilt) * p.heelRadius;
  const floor = (p.ankle + HEEL_CAP) * Math.cos(tilt) + heel * Math.sin(tilt);
  const lift = Math.max(0, floor - ankle.y);
  ankle.y += lift;
  ball.y += lift;
  toe.y += lift;
  // Retain a narrow transition at contact. Switching abruptly from
  // a swinging leg to full reach would snap the knee straight.
  const horizontal = hip.clone().sub(ankle).setY(0);
  // As the foot passes under the hip at full rise, ease out the
  // requested knee fold instead of snapping to zero horizontal reach.
  // A standing leg spends its reserve of flexion before its shoe gives way.
  const standing = Math.max(1 - smoothstep(foot.progress / .4), smoothstep((foot.progress - .4) / .6));
  const straight = Math.sqrt(p.thigh ** 2 + p.shin ** 2 + 2 * p.thigh * p.shin * Math.cos(lerp(.16, .1, rise)));
  const full = lerp(leg, Math.max(leg, straight), standing);
  const span = full ** 2 - (hip.y - ankle.y) ** 2;
  const brush = .16 * foot.swing;
  const reach = brush > 0 && span < brush ** 2
    ? brush * Math.exp(.5 * (span / brush ** 2 - 1))
    : Math.sqrt(Math.max(0, span));
  const excess = horizontal.length() - reach;
  const ease = Math.min(reach, Math.hypot(lerp(.048, .03, standing), foot.swing * .27));
  if (excess > -ease) {
    const correction = excess >= ease ? excess : (excess + ease) ** 2 / (4 * ease);
    horizontal.setLength(correction);
    ankle.add(horizontal);
    ball.add(horizontal);
    toe.add(horizontal);
  }
  return { forward, ankle, ball, toe };
}

// The stride comes from the knees. Lower the hips until both legs,
// at a fixed share of their length, span the drive with the hips centred.
const REACH = 0.975;
/** Share of that lowering the dancers take, to stay tall over long legs instead of sitting into the step. */
const DEPTH = .78;
/** How much further the legs straighten to stand tall, as a share of their length. */
const TALL = .02;
/** And further again at the top of the rise. */
const CREST = .04;
export function lowering(stride: number, leg: number): number {
  const half = Math.min(stride / (2 * leg), REACH * 0.9);
  return Math.max(0.08, 0.946 - Math.sqrt(REACH ** 2 - half ** 2));
}

interface FootTarget {
  forward: Vector3;
  ankle: Vector3;
  ball: Vector3;
  toe: Vector3;
}

interface Stance {
  pelvis: Vector3;
  hips: number;
  /** Across the hips to the dancer's left. */
  left: Vector3;
  lHip: Vector3;
  rHip: Vector3;
  L: FootTarget;
  R: FootTarget;
}

/** The hips and where each foot will be placed, before the legs are solved. */
function stance(f: DancerFrame, p: Proportions, travel: Vector3, hips: number): Stance {
  const hipLeft = leftOf(hips);
  const leg = p.thigh + p.shin;
  const extension = 0.946 + CREST * f.rise + TALL * f.tall - DEPTH * lowering(f.stride, leg) * f.compression;
  const pelvis = toWorld(f.body.pos, p.ankle + leg * extension + 0.062 * f.rise).add(travel);
  const lHip = pelvis.clone().addScaledVector(hipLeft, p.hipHalf);
  const rHip = pelvis.clone().addScaledVector(hipLeft, -p.hipHalf);
  const target = (hip: Vector3, foot: FootState) => ({
    ...footTargets(hip, foot, p, f.rise),

  });
  return { pelvis, hips, left: hipLeft, lHip, rHip, L: target(lHip, f.feet.L), R: target(rHip, f.feet.R) };
}

function core(f: DancerFrame, p: Proportions, st: Stance, leader?: Core): Core {
  const hipLeft = st.left;
  const heading = f.body.heading + f.twist;
  const forward = forwardOf(heading);
  const left = leftOf(heading);
  const { pelvis, lHip, rHip } = st;
  const legIK = (hip: Vector3, { ankle, ball, toe }: FootTarget): [Vector3, Vector3, Vector3, Vector3] => {
    // Let the foot swivel ahead of the knee. Guide the passing knee
    // under its own hip so the partners have room to bend past each other.
    const sideways = ankle.clone().sub(hip).dot(hipLeft);
    const direction = forwardOf(st.hips);
    const pole = hip.clone().add(direction).addScaledVector(hipLeft, (hip===lHip?.27:-.06) - .04*Math.tanh(sideways/.15));
    // Shoe separation can put the ankle just beyond reach. Shorten
    // the reach along the floor so a crossing foot doesn't pop up.
    const limit = p.thigh + p.shin - .001;
    const reach = ankle.distanceTo(hip);
    const target = ankle.clone();
    if (reach > limit - .002) {
      const length = limit - .002 * Math.exp((limit - .002 - reach) / .002);
      const vertical = hip.y - ankle.y;
      const radius = Math.sqrt(Math.max(0, length ** 2 - vertical ** 2));
      target.sub(hip).setY(0).setLength(radius).add(hip);
      target.y = Math.max(ankle.y, hip.y - length);
    }
    const [knee, reached] = twoBone(hip, target, p.thigh, p.shin, pole);
    const shift = reached.clone().sub(ankle);
    return [knee, reached, ball.clone().add(shift), toe.clone().add(shift)];
  };
  const [lKnee, lAnkle, lBall, lToe] = legIK(lHip, st.L);
  const [rKnee, rAnkle, rBall, rToe] = legIK(rHip, st.R);

  const shoulderRoll = f.sway * 0.16;
  const sway = shoulderRoll + p.leftTilt;
  // Lift from the ribcage as the feet rise so the neck can remain neutral.
  const lean = leader ? p.lean - .10 * f.rise + .14 * f.sway ** 2 * (1 - f.rise) : p.lean;
  const vertical = UP.clone().multiplyScalar(Math.cos(sway)).addScaledVector(left, Math.sin(sway));
  const incline = (angle: number) => vertical.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward, -Math.sin(angle));
  const spine = incline(lean);
  const nape = leader ? incline(p.poise) : spine;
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
    const outward = pelvis.clone().sub(leader.pelvis).setY(0).setLength(.198).applyAxisAngle(UP, -.22);
    outward.lerp(front.clone().multiplyScalar(.201).addScaledVector(leader.left, -.074), closed);
    waist.copy(contact).add(outward).setY(pelvis.y + WAIST_HEIGHT);
    for (const [line, back] of [[spine, lean], [nape, p.poise]] as const) {
      const extension = axis.clone().multiplyScalar(Math.cos(back))
        .addScaledVector(front, .76 * Math.sin(back)).addScaledVector(leader.left, -.65 * Math.sin(back));
      extension.y = lerp(extension.y, line.y, .6);
      line.lerp(extension, closed).normalize();
    }
  }
  const chest = waist.clone().addScaledVector(spine, p.torso - WAIST_HEIGHT);
  // Carry the neck and crown on beyond the ribcage. In the video her ribs
  // stay near upright while her head extends away from him.
  const neck = chest.clone().addScaledVector(nape, p.neck);
  const head = neck.clone().addScaledVector(nape, p.head);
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
    ? left.clone().cross(nape).normalize().applyAxisAngle(nape, .42 + .12 * f.sway + .12 * Math.tanh(f.twist))
    : forwardOf(heading + .46).setY(.12).normalize();
  const headFront = head.clone().addScaledVector(sight, .12);
  const lClavicle = chest.clone().addScaledVector(left, CLAVICLE_ROOT);
  const rClavicle = chest.clone().addScaledVector(left, -CLAVICLE_ROOT);
  return { pelvis, waist, chest, neck, head, headFront, lClavicle, rClavicle, lHip, rHip, lKnee, rKnee, lAnkle, rAnkle, lBall, rBall, lToe, rToe, left };
}

/** How far down each thigh the band sits, and how far apart it holds the two there. */
const BAND = { at: .7, length: .09 };
/** How firmly each knee keeps its own line against the band. */
const STIFFNESS = .004;
/** The furthest the band swings a knee about the line from hip to ankle, in radians. */
const BAND_SWING = .8;

/**
 * An elastic band around his right thigh and her left. It draws the two
 * together when they part, and the flesh between keeps each on its own side.
 * Each knee swings about its hip and ankle, so the feet stay where they stand
 * and turn as they please. Solved in one damped step, with no contact to
 * switch on or off, so the knees move as smoothly as the stance.
 */
function band(m: Core, l: Core) {
  const legs = [{ hip: m.rHip, knee: m.rKnee, ankle: m.rAnkle }, { hip: l.lHip, knee: l.lKnee, ankle: l.lAnkle }].map(leg => {
    const axis = leg.ankle.clone().sub(leg.hip).normalize();
    const thigh = leg.knee.clone().sub(leg.hip);
    // How the band's end moves as the knee swings.
    return { ...leg, axis, thigh, move: axis.clone().cross(thigh).multiplyScalar(BAND.at) };
  });
  const [his, hers] = legs as [typeof legs[number], typeof legs[number]];
  const hips = hers.hip.clone().sub(his.hip);
  // Her left hip is on his right, so the thighs lie side by side along the
  // line both pairs of hips share, closing in from the hips to the band.
  const beside = m.rHip.clone().sub(m.lHip).add(l.lHip).sub(l.rHip).setLength(BAND.length);
  const slack = beside.addScaledVector(hips, 1 - BAND.at);
  const stretch = hips.addScaledVector(hers.thigh, BAND.at).addScaledVector(his.thigh, -BAND.at).sub(slack);
  // Least squares for the two swings that take up the stretch.
  const a = his.move.lengthSq() + STIFFNESS, b = -his.move.dot(hers.move), c = hers.move.lengthSq() + STIFFNESS;
  const p = his.move.dot(stretch), q = -hers.move.dot(stretch);
  const det = a * c - b * b;
  for (const [{ hip, knee, axis, thigh }, swing] of [[his, (c * p - b * q) / det], [hers, (a * q - b * p) / det]] as const) {
    knee.copy(hip).add(thigh.applyAxisAngle(axis, BAND_SWING * Math.tanh(swing / BAND_SWING)));
  }
}

export interface CouplePose {
  man: Skeleton;
  lady: Skeleton;
  event: StepEvent;
  manBody: Body;
  /** Progress through the current step, 0..1. */
  u: number;
}

// Look along the shared promenade step, including during the whisk
// into it and the turn out. A crossing foot can move against this line.
function promenadeDirection(timeline: Timeline, i: number, heading: number) {
  const { events } = timeline;
  // The couple opens over the step before the one that ends in promenade.
  const opening = events[i]!.positionFrom !== 'promenade' && events[i + 1]?.positionTo === 'promenade';
  const step = [events[i], events[i + 1], opening ? events[i + 2] : undefined, events[i - 1], events[i - 2]]
    .find(e => e?.positionFrom === 'promenade' && e.positionTo === 'promenade');
  if (step) {
    const travel = add(sub(step.man.bodyTo.pos, step.man.bodyFrom.pos),
      sub(step.lady.bodyTo.pos, step.lady.bodyFrom.pos));
    if (Math.hypot(travel.x, travel.y) > .001) return toWorld(travel).normalize();
  }
  // A standalone figure can end in promenade before the next drive.
  return forwardOf(heading + EIGHTH);
}

/** Keeps each dancer's own shoes side by side, the left one on the left. */
function constrain(man: Stance, lady: Stance) {
  for (const [s, p] of [[man, MAN], [lady, LADY]] as const) {
    const spread = s.L.ankle.clone().sub(s.R.ankle).dot(s.left);
    const apart = Math.max(0, SHOE_GAP - spread) / 2;
    for (const [{ ankle, ball, toe, forward }, hip, shift] of [[s.L, s.lHip, apart], [s.R, s.rHip, -apart]] as const) {
      const prev = ankle.distanceToSquared(hip);
      ankle.addScaledVector(s.left, shift);
      ball.addScaledVector(s.left, shift);
      toe.addScaledVector(s.left, shift);
      const diff = ankle.distanceToSquared(hip) - prev;
      const length = ball.distanceTo(ankle);
      const height = hip.y - Math.sqrt((hip.y - ankle.y) ** 2 - diff);
      const max = TOE_HEIGHT + length * Math.sin(BEND.from + BEND.over);
      const min = p.ankle + .004;
      if (ankle.y >= min && toe.y < TOE_HEIGHT + .0001) {
        ankle.y = lerp(ankle.y, clamp(height, min, max), smoothstep((ankle.y - min) / .02));
        ball.copy(ankle).addScaledVector(forward, Math.sqrt(length ** 2 - (ankle.y - TOE_HEIGHT) ** 2)).setY(TOE_HEIGHT);
        toe.copy(ball).addScaledVector(forward, FOREFOOT);
      }
    }
  }
}

/** Which way the couple's lanes run, as the man's heading, and which way each dancer's hips face. */
interface Facing {
  couple: number;
  man: number;
  lady: number;
}

/** Share of the turn into promenade that each dancer takes in the hips. The rest is in the shoulders and feet. */
const OPENING = { man: 1, lady: .8 };

function facingOf(man: DancerFrame, lady: DancerFrame): Facing {
  const yaw = Math.atan2(lady.body.pos.y - man.body.pos.y, lady.body.pos.x - man.body.pos.x) + standing(lady.body.heading - man.body.heading).round;
  const turn = Math.sin((man.feet.L.heading+man.feet.R.heading)/2-yaw);
  const couple = yaw + clamp(Math.asin(turn),-.04,.04)*(1-smoothstep((Math.abs(turn)-.1)/.55));
  const open = (hips: number, body: number, share: number) => hips + share * smoothstep(man.promenade / .4) * wrapAngle(body - hips);
  return {
    couple,
    man: open(couple, man.body.heading, OPENING.man),
    lady: open(couple + Math.PI, lady.body.heading, OPENING.lady),
  };
}

/** The furthest a shoe lands turned from the hips. */
const POINT = .4;

/**
 * How far a landing shoe points away from its own dancer's hips. The partner
 * on the inside of a turn steps back into it, then points the next foot where
 * the turn will finish. The partner outside turns that foot only with the body.
 */
function pointing(timeline: Timeline, i: number, who: Role) {
  const ev = timeline.events[i]!, previous = timeline.events[i - 1], next = timeline.events[i + 1];
  if (ev[who].hold || ev[who].closing) return 0;
  const back = (e: StepEvent | undefined) => !!e && /^[LR]F (diag )?back/.test(e.step[who]);
  if (!next) return 0;
  const turn = clamp(next.step.turn * EIGHTH, -POINT, POINT);
  // The back step itself already turns under toward the new line.
  if (ev.step.count === '1' && back(ev)) return .6 * turn;
  return back(previous) && next.step.turn * ev.step.turn > 0 ? turn : 0;
}

/** How far a shoe set down on the way into promenade may wait, turned, for the hips to open over it. */
const WAIT = 1.2;

/**
 * Where a shoe points in promenade. Stepping into it his point diagonally to
 * the wall and hers diagonally to the centre. Stepping through, both turn in
 * towards the line they travel along.
 */
function promenadePoint(timeline: Timeline, i: number, who: Role, hips: number): Print['heading'] | undefined {
  const ev = timeline.events[i]!, next = timeline.events[i + 1];
  const through = stepsThrough(ev);
  const enters = [ev, next].find(e => e && e.positionFrom !== 'promenade' && e.positionTo === 'promenade');
  if (!through && !enters) return undefined;
  const his = (through ? ev : enters!).man.bodyTo.heading;
  const inward = through ? .35 : 0;
  const target = who === 'man' ? his + inward : his + Math.PI / 2 - inward;
  const most = through ? POINT : WAIT - .2;
  return hips + clamp(wrapAngle(target - hips), -most, most);
}

/** How far each dancer's feet stand back from the hips, so the partners' toes meet instead of overlapping. */
const SET_BACK = .055;

function tracks(man: DancerFrame, lady: DancerFrame, facing: Facing) {
  const heading = facing.couple;
  const x = -Math.sin(heading), y = Math.cos(heading);
  const back = ({ feet: { L, R } }: DancerFrame) => SET_BACK * (1 - smoothstep((dist(L.pos, R.pos) - .2) / .5));
  const setBack = { man: back(man), lady: back(lady) };
  const lateral = (foot: FootState) => x * foot.pos.x + y * foot.pos.y;
  const place = (who: Role, which: Foot, at: number) => {
    const dancer = who === 'man' ? man : lady, foot = dancer.feet[which];
    const yaw = who === 'man' ? heading : heading + Math.PI;
    const delta = at - lateral(foot);
    foot.pos = { x: foot.pos.x + x * delta, y: foot.pos.y + y * delta };
    const pos = dancer.body.pos;
    const fwd = ((foot.pos.x-pos.x)*y - (foot.pos.y-pos.y)*x)*side*.78 + .007 * smoothstep(foot.pitch/.09)*(who === 'man' ? 1 : -1);
    foot.pos.x-=y*fwd;
    foot.pos.y+=x*fwd;
    foot.pos = sub(foot.pos, scale(dir(yaw), setBack[who]));
    foot.heading = facing[who];
  };
  const a = (lateral(man.feet.L) + lateral(lady.feet.R)) / 2;
  const b = (lateral(man.feet.R) + lateral(lady.feet.L)) / 2;
  // The partner outside a turn covers more floor, so on an open stride each
  // keeps some of their own width instead of matching the other's.
  const uneven = .5 * smoothstep((a - b - .19) / .75);
  const own = uneven * clamp((lateral(man.feet.L) - lateral(man.feet.R) - lateral(lady.feet.R) + lateral(lady.feet.L)) / 4, -.12, .12);
  const mid = (x*(man.body.pos.x+lady.body.pos.x) + y*(man.body.pos.y+lady.body.pos.y))/2;
  const centre = mid + clamp((a+b)/2-mid,-.17,.17) - .09*man.sway*man.rise;
  const side = smoothstep((a-b-.19)/.75);
  const width = Math.max(SHOE_GAP / 2, (a-b)/2 + .18 * side);
  const half = .04;
  place('man', 'L', centre + width + half + own);
  place('lady', 'R', centre + width - half - own);
  place('man', 'R', centre - width + half - own);
  place('lady', 'L', centre - width - half + own);
}

type Role = 'man' | 'lady';
type Frames = ReturnType<typeof frames>;
const ROLES = ['man', 'lady'] as const;
const SIZE = { man: MAN, lady: LADY };

/** Where a shoe stands: the toe joint, which it also swivels about. */
interface Print {
  toe: Vec2;
  heading: number;
  /** Set down turned, waiting for the hips to open into promenade. */
  waits?: boolean;
}

interface Prints {
  start: Record<Foot, Print>;
  /** The print left by each event's stepping foot. */
  steps: Print[];
}

/** The print a foot stands on before event `i` moves it. */
function standingPrint(timeline: Timeline, prints: Prints, who: Role, foot: Foot, i: number): Print {
  let k = i - 1;
  while (k >= 0 && (timeline.events[k]![who].foot !== foot || timeline.events[k]![who].hold)) k--;
  return k < 0 ? prints.start[foot] : prints.steps[k]!;
}

/** How far the hips turn over a standing shoe before it starts to swivel. */
const HIP_TURN = .6;
function swivel({ heading: print, waits }: Pick<Print, 'heading' | 'waits'>, hips: number) {
  const turn = wrapAngle(hips - print);
  const excess = Math.abs(turn) - (waits ? WAIT : HIP_TURN);
  const eased = excess <= -.2 ? 0 : excess >= .2 ? excess : (excess + .2) ** 2 / .8;
  return print + Math.sign(turn) * eased;
}

/** The moving lanes the free shoes follow, read at one instant. */
function lanes(f: Frames) {
  const facing = facingOf(f.man, f.lady);
  tracks(f.man, f.lady, facing);
  const s = stances(f, facing);
  constrain(s.man, s.lady);
  const print = (who: Role, foot: Foot): Print => {
    const { toe } = s[who][foot];
    return { toe: { x: toe.x, y: -toe.z }, heading: f[who].feet[foot].heading };
  };
  return { facing, print };
}

const framesAt = (timeline: Timeline, t: number) => {
  const i = eventAt(timeline, t), ev = timeline.events[i]!;
  return frames(timeline, i, clamp((t - ev.t0) / (ev.t1 - ev.t0), 0, 1));
};

const offset = (to: Print, from: Print): Print => ({ toe: sub(to.toe, from.toe), heading: wrapAngle(to.heading - from.heading) });

interface Shoe extends Print {
  who: Role;
  foot: Foot;
  /** How far this shoe may give way. One already standing can't move. */
  free: number;
  /** The other foot closes to this one next, so keep room for both. */
  pair?: boolean;
  /** Steps off again while the landing shoe stands, so that shoe need not keep clear of it through the turn. */
  leaves?: boolean;
  /** Where this shoe crosses the other, if it may shift from there by up to `CROSS.give`. */
  crossed?: Vec2;
}

// Across the couple from the leader's left, the order in which shoes pass.
const LANE = { man: { L: 3, R: 1 }, lady: { L: 0, R: 2 } };
/** Between the centres of two shoes standing side by side. */
const SHOE_GAP = .096;
/** Centres of the discs that cover a shoe, measured back from the toe joint. */
const SOLE = [-.022, .05, .12, .19];
/** Reach of a standing shoe's pull on one landing beside it, in metres. */
const NEAR = .2;
/** How far the heel may lift to keep a standing shoe in reach. */
const HEEL_LIFT = .06;
/** Share of a swing spent leaving one print, and again settling on the next. */
const EASE = .5;

/**
 * Parts the free shoes from the others, given which way the hips face.
 * Standing partners part fore and aft when that is shorter, so each can close.
 * A passing shoe has to go by on its own side.
 */
function separate(shoes: readonly Shoe[], hips: number, passing = false) {
  const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
  const ahead = dir(hips), across = dir(hips + Math.PI / 2);
  const sole = (s: Shoe, mate: boolean) => {
    const beside = scale(dir(s.heading + Math.PI / 2), s.foot === 'L' ? -SHOE_GAP : SHOE_GAP);
    const own = SOLE.map(d => sub(s.toe, scale(dir(s.heading), d)));
    return mate ? [...own, ...own.map(p => add(p, beside))] : own;
  };
  for (const [i, a] of shoes.entries()) {
    for (const b of shoes.slice(i + 1)) {
      if (!a.free && !b.free) continue;
      if (a.leaves || b.leaves) continue;
      const side = Math.sign(LANE[a.who][a.foot] - LANE[b.who][b.foot]);
      const partners = a.who !== b.who;
      const closing = partners && (a.pair || b.pair);
      let aside = 0, apart = 0;
      for (const p of sole(a, partners && !!a.pair)) for (const q of sole(b, partners && !!b.pair)) {
        const d = sub(p, q), along = dot(d, ahead), lateral = side * dot(d, across);
        const clear = (x: number) => Math.sqrt(Math.max(0, SHOE_GAP ** 2 - x ** 2));
        if (clear(along)) {
          const push = clear(along) - lateral;
          aside = Math.max(aside, passing ? push * (1 - smoothstep(-lateral / SHOE_GAP)) : push);
        }
        if (clear(lateral)) apart = Math.max(apart, clear(lateral) + along);
      }
      // Shoes are listed his then hers, and she stands ahead of him.
      const push = partners && !passing && (closing || apart < aside) ? scale(ahead, -apart) : scale(across, side * aside);
      const total = a.free + b.free;
      a.toe = add(a.toe, scale(push, a.free / total));
      b.toe = sub(b.toe, scale(push, b.free / total));
    }
  }
}

/** Draws a landing shoe in until the leg can stay on it with the heel released. */
function withinReach(shoe: Shoe, at: Stance) {
  const p = SIZE[shoe.who];
  const hip = shoe.foot === 'L' ? at.lHip : at.rHip;
  const ankle = sub(shoe.toe, scale(dir(swivel(shoe, at.hips)), .5 * p.foot));
  const leg = .975 * (p.thigh + p.shin);
  const reach = Math.sqrt(leg ** 2 - Math.min(hip.y - p.ankle - HEEL_LIFT, .9 * leg) ** 2);
  const away = sub({ x: hip.x, y: -hip.z }, ankle);
  const length = Math.hypot(away.x, away.y);
  if (length > reach) shoe.toe = add(shoe.toe, scale(away, 1 - reach / length));
}

// In promenade the inside feet step through, past the order the lanes keep,
// so the lanes would set the foot down short of the stride.
const stepsThrough = (ev: StepEvent) => ev.positionFrom === 'promenade' && ev.positionTo === 'promenade';

/** How far a crossing foot lands behind or ahead of the other, and past it, and how far hers may shift from there to stay in reach. */
const CROSS = { along: .19, over: .06, give: .15 };

/** Which way a dancer's own foot crosses: -1 behind the other, 1 in front, 0 not at all. */
const crossing = (ev: StepEvent, who: Role) => /crosses .*behind/.test(ev.step[who]) ? -1 : /crosses in front/.test(ev.step[who]) ? 1 : 0;

const besides = (ev: StepEvent) => ['close', 'crossBehind', 'crossFront'].includes(String(ev.step.dir));

const printsOf = new WeakMap<Timeline, Record<Role, Prints>>();

/**
 * Lays each print where its shoe can stand until lift-off. The lanes follow
 * the moving bodies, so reading them again later would slide a standing foot.
 */
function footprints(timeline: Timeline) {
  const cached = printsOf.get(timeline);
  if (cached) return cached;
  const { events } = timeline;
  const start = lanes(framesAt(timeline, 0)).print;
  const first = (who: Role): Prints => ({ start: { L: start(who, 'L'), R: start(who, 'R') }, steps: [] });
  const out = { man: first('man'), lady: first('lady') };
  for (const [i, ev] of events.entries()) {
    const t = transferBeat(ev);
    const { print, facing } = lanes(framesAt(timeline, t));
    const through = stepsThrough(ev);
    const next = events[i + 1];
    // Set the supporting foot for a close where the pair will finish.
    const closed = next && (next.man.closing || next.lady.closing) ? lanes(framesAt(timeline, transferBeat(next))) : undefined;
    // A closing or crossing foot belongs beside the other, whatever the reach.
    // Hers gives way a little crossing into promenade, where her hips would
    // otherwise drag it along as she strides on.
    const tight = besides(ev);
    const shoes = ROLES.flatMap(who => (['L', 'R'] as const).map((foot): Shoe => {
      const free = Number(ev[who].foot === foot && !ev[who].hold);
      const laned = print(who, foot);
      if (!free) return { ...standingPrint(timeline, out[who], who, foot, i), who, foot, free };
      if (ev[who].closing) {
        const other = foot === 'L' ? 'R' : 'L';
        const beside = standingPrint(timeline, out[who], who, other, i);
        // Stay within the turn a standing shoe can hold without swivelling.
        const hips = facing[who];
        const heading = hips - clamp(wrapAngle(hips - beside.heading), .2 - HIP_TURN, HIP_TURN - .2);
        const left = dir(heading + Math.PI / 2);
        return { toe: add(beside.toe, scale(left, foot === 'L' ? SHOE_GAP : -SHOE_GAP)), heading, who, foot, free: 0 };
      }
      const point = promenadePoint(timeline, i, who, facing[who]);
      const waits = point !== undefined && !through;
      const crossed = crossing(ev, who);
      if (crossed) {
        const beside = standingPrint(timeline, out[who], who, foot === 'L' ? 'R' : 'L', i);
        // Cross as the hips will face once the weight is on, since she is still opening.
        const settled = framesAt(timeline, lerp(t, next ? transferBeat(next) : timeline.beats, .5));
        const hips = facingOf(settled.man, settled.lady)[who];
        const ahead = dir(hips), left = dir(hips + Math.PI / 2);
        const toe = add(beside.toe, add(scale(ahead, crossed * CROSS.along), scale(left, foot === 'L' ? -CROSS.over : CROSS.over)));
        return { toe, heading: point ?? facing[who], waits, who, foot, free: 0, crossed: who === 'lady' && ev.positionTo === 'promenade' ? toe : undefined };
      }
      const pair = !!next && next[who].closing && next[who].foot !== foot && !next[who].hold;
      const toe = through ? add(ev[who].footTo, scale(dir(laned.heading), SIZE[who].foot))
        : closed && pair ? closed.print(who, foot).toe : laned.toe;
      return { toe, heading: point ?? laned.heading + pointing(timeline, i, who), waits, who, foot, free, pair };
    }));
    const liftOff = next ? transferBeat(next) : timeline.beats;
    const stance = [.5, 1].map(u => {
      const f = framesAt(timeline, lerp(t, liftOff, u));
      const facing = facingOf(f.man, f.lady);
      return { facing, targets: stances(f, facing) };
    });
    if (through) {
      // His inside foot and hers step through together, at an angle to each
      // other. Part them along the line between the dancers.
      const [his, hers] = ROLES.map(who => shoes.find(s => s.who === who && s.foot === ev[who].foot)!) as [Shoe, Shoe];
      const { man, lady } = stance[0]!.targets;
      const line = lady.pelvis.clone().sub(man.pelvis).setY(0).normalize();
      const away = { x: line.x, y: -line.z };
      const discs = (s: Shoe) => SOLE.map(d => sub(s.toe, scale(dir(s.heading), d)));
      let overlap = 0;
      for (const p of discs(his)) for (const q of discs(hers)) {
        const d = sub(q, p), along = d.x * away.x + d.y * away.y;
        const room = SHOE_GAP ** 2 - (d.x ** 2 + d.y ** 2 - along ** 2);
        if (room > 0) overlap = Math.max(overlap, Math.sqrt(room) - along);
      }
      his.toe = sub(his.toe, scale(away, his.free * overlap / 2));
      hers.toe = add(hers.toe, scale(away, hers.free * overlap / 2));
    } else {
      // Keep the charted spacing from any shoe already standing nearby.
      for (const shoe of shoes) {
        if (!shoe.free) continue;
        let shift: Vec2 = { x: 0, y: 0 }, total = .15;
        for (const other of shoes) {
          if (other.free) continue;
          const charted = print(other.who, other.foot).toe;
          const apart = sub(charted, shoe.toe);
          const weight = Math.exp(-(apart.x ** 2 + apart.y ** 2) / NEAR ** 2);
          shift = add(shift, scale(sub(other.toe, charted), weight));
          total += weight;
        }
        shoe.toe = add(shoe.toe, scale(shift, 1 / total));
      }
      for (let pass = 0; pass < 12; pass++) {
        for (const shoe of shoes) {
          const placed = tight ? shoe.crossed : shoe.free;
          if (placed && ev[shoe.who].weight) for (const { targets } of stance) withinReach(shoe, targets[shoe.who]);
          if (shoe.crossed) {
            const shift = sub(shoe.toe, shoe.crossed);
            shoe.toe = add(shoe.crossed, scale(shift, Math.min(1, CROSS.give / Math.max(1e-9, Math.hypot(shift.x, shift.y)))));
          }
        }
        // The standing shoes then swivel side by side. Only by the end of
        // the turn is the closing foot there too.
        for (const [k, hips] of [facing, ...stance.map(s => s.facing)].entries()) {
          const turned = shoes.map(s => ({ ...s, pair: s.pair && k === stance.length, leaves: k > 0 && !!next && next[s.who].foot === s.foot && !next[s.who].hold, heading: swivel(s, hips[s.who]) }));
          separate(turned, hips.couple);
          turned.forEach(({ toe }, k) => { shoes[k]!.toe = toe; });
        }
      }
    }
    for (const who of ROLES) {
      // A foot that takes the weight where it stands keeps its print.
      if (dist(ev[who].footFrom, ev[who].footTo) < .02 && !ev[who].hold) {
        out[who].steps.push(standingPrint(timeline, out[who], who, ev[who].foot, i));
        continue;
      }
      const { toe, heading, waits = false } = shoes.find(s => s.who === who && s.foot === ev[who].foot)!;
      out[who].steps.push({ toe, heading, waits });
    }
  }
  printsOf.set(timeline, out);
  return out;
}

const swingsOf = new WeakMap<Timeline, Map<number, Record<Role, { lift: Print; land: Print }>>>();

/** How far each end of a swing is from the lanes: where it lifts, and where it lands. */
function swingOffsets(timeline: Timeline, i: number, takeoff: number) {
  let cache = swingsOf.get(timeline);
  if (!cache) swingsOf.set(timeline, cache = new Map());
  const cached = cache.get(i);
  if (cached) return cached;
  const prints = footprints(timeline);
  const ev = timeline.events[i]!;
  const lift = lanes(framesAt(timeline, takeoff)), land = lanes(framesAt(timeline, transferBeat(ev)));
  const ends = (who: Role) => {
    const { foot } = ev[who];
    const from = standingPrint(timeline, prints[who], who, foot, i);
    return {
      lift: offset({ ...from, heading: swivel(from, lift.facing[who]) }, lift.print(who, foot)),
      land: offset(prints[who].steps[i]!, land.print(who, foot)),
    };
  };
  const out = { man: ends('man'), lady: ends('lady') };
  cache.set(i, out);
  return out;
}

const between = (a: Print, b: Print, u: number): Print => ({
  toe: lerp2(a.toe, b.toe, u),
  heading: a.heading + u * wrapAngle(b.heading - a.heading),
});

/**
 * Stands one shoe on its print and swings the other along its lane to the
 * next. `lead` is how far the loaded shoes are from where the bodies' own
 * path would have them.
 */
function ground(timeline: Timeline, f: Frames, progress?: number): { facing: Facing; lead: Vec2 } {
  const { facing, print } = lanes(f);
  const prints = footprints(timeline);
  const offsets = swingOffsets(timeline, f.swinging, f.takeoff);
  let lead: Vec2 = { x: 0, y: 0 };
  for (const who of ROLES) {
    const step = timeline.events[f.swinging]![who];
    for (const foot of ['L', 'R'] as const) {
      const state = f[who].feet[foot];
      if (progress !== undefined && foot === step.foot && !step.hold) state.progress = progress;
      const from = standingPrint(timeline, prints[who], who, foot, f.swinging);
      let shoe: Print = { ...from, heading: swivel(from, facing[who]) };
      const u = state.progress;
      if (foot === step.foot && u > 0) {
        const lane = print(who, foot), { lift, land } = offsets[who];
        const swung = {
          toe: add(lane.toe, lerp2(lift.toe, land.toe, u)),
          heading: lane.heading + lerp(lift.heading, land.heading, u),
        };
        // Keep the swing's own pace from print to print, and curve aside
        // with the lane, which travels with the bodies.
        const to = prints[who].steps[f.swinging]!;
        const line = between(shoe, to, u), way = sub(to.toe, shoe.toe), far = len(way);
        const off = sub(swung.toe, line.toe);
        const along = far > .01 ? (off.x * way.x + off.y * way.y) / far ** 2 : 0;
        const curve = smoothstep(u / EASE) * smoothstep((1 - u) / EASE);
        shoe = {
          toe: add(line.toe, scale(sub(off, scale(way, along)), curve)),
          heading: line.heading + curve * wrapAngle(swung.heading - line.heading),
        };
      }
      lead = add(lead, scale(sub(shoe.toe, print(who, foot).toe), state.support / 2));
      state.heading = shoe.heading;
      state.pos = sub(shoe.toe, scale(dir(shoe.heading), SIZE[who].foot));
    }
  }
  return { facing, lead };
}

/** Samples per beat of the bodies' shift, and the spread of its average in beats. */
const RATE = 8;
const SPREAD = .35;
const leansOf = new WeakMap<Timeline, Vec2[]>();
const leadsOf = new WeakMap<Timeline, Vec2[]>();

/**
 * Carries both bodies over the shoes they stand on. The charted path passes
 * the standing feet at a constant glide, so without this the couple would
 * overrun them. Averaged over a beat to keep the travel even.
 */
function carry(timeline: Timeline, f: Frames, t: number) {
  let leads = leadsOf.get(timeline);
  if (!leads) {
    const raw = Array.from({ length: Math.ceil(timeline.beats * RATE) + 1 }, (_, k) =>
      ground(timeline, framesAt(timeline, Math.min(timeline.beats, k / RATE))).lead);
    const weights = Array.from({ length: 4 * RATE + 1 }, (_, j) => Math.exp(-(((j / RATE - 2) / SPREAD) ** 2) / 2));
    leads = raw.map((_, k) => {
      let sum: Vec2 = { x: 0, y: 0 }, total = 0;
      weights.forEach((w, j) => {
        const at = raw[k + j - 2 * RATE];
        if (!at) return;
        sum = add(sum, scale(at, w));
        total += w;
      });
      return scale(sum, 1 / total);
    });
    // A held shape stays still over its feet.
    for (const ev of timeline.events) {
      if (ev.t1 - ev.t0 <= 1) continue;
      const settled = raw[Math.round((ev.t0 + 1) * RATE)]!;
      leads = leads.map((lead, k) => {
        const t = k / RATE;
        return lerp2(lead, settled, smoothstep((t - ev.t0 + .25) / 1) * (1 - smoothstep((t - ev.t1 + .4) / 1)));
      });
    }
    leadsOf.set(timeline, leads);
  }
  const x = t * RATE, k = Math.floor(x);
  const at = (j: number) => leads[clamp(j, 0, leads.length - 1)]!;
  const leans = leansOf.get(timeline);
  const lean = (j: number) => leans![clamp(j, 0, leans!.length - 1)]!;
  const along = spline(at(k - 1), at(k), at(k + 1), at(k + 2), x - k);
  const shift = leans ? add(along, spline(lean(k - 1), lean(k), lean(k + 1), lean(k + 2), x - k)) : along;
  for (const who of ROLES) f[who].body = { ...f[who].body, pos: add(f[who].body.pos, shift) };
}

/** Catmull-Rom, which keeps the speed continuous through the points. */
function spline(a: Vec2, b: Vec2, c: Vec2, d: Vec2, u: number): Vec2 {
  const at = (a: number, b: number, c: number, d: number) =>
    b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
  return { x: at(a.x, b.x, c.x, d.x), y: at(a.y, b.y, c.y, d.y) };
}

function stances(f: Frames, facing: Facing, sink = 0) {
  // Carry both hips into the sway before solving the legs against the floor,
  // so the line inclines from the feet instead of bending at the waist.
  const travel = leftOf(f.man.body.heading + f.man.twist).multiplyScalar(.1 * f.man.sway);
  travel.y -= sink;
  return {
    man: stance(f.man, MAN, travel, facing.man),
    lady: stance(f.lady, LADY, travel, facing.lady),
  };
}

/** Rounds of drawing prints in, and the instants each standing shoe is checked at. */
const ROUNDS = 20;
const CHECKS = 5;
/** The furthest the hips sink to keep a stride before its print is drawn in. */
const SINK = .04;
/** Drag too small to see, in metres. */
const SLACK = .004;
/** Share of the remaining drag the bodies and the prints each take up per round. The bodies go first, to keep the strides long. */
const BODY_GAIN = .9;
const PRINT_GAIN = .12;
const sinksOf = new WeakMap<Timeline, number[]>();

/** How far the legs drag a shoe off its print, for want of reach. */
function drag(at: Stance, f: DancerFrame, who: Role, foot: Foot): Vec2 {
  const { toe } = at[foot], state = f.feet[foot];
  return sub({ x: toe.x, y: -toe.z }, add(state.pos, scale(dir(state.heading), SIZE[who].foot)));
}

const size = (v: Vec2) => Math.hypot(v.x, v.y);

/** Splits the difference between the strongest pull and the strongest against it. */
function balance(pulls: readonly Vec2[]): Vec2 {
  let worst: Vec2 = { x: 0, y: 0 };
  for (const v of pulls) if (size(v) > size(worst)) worst = v;
  const length = size(worst);
  if (!length) return worst;
  const against = Math.min(0, ...pulls.map(v => (v.x * worst.x + v.y * worst.y) / length));
  return scale(worst, (length + against) / length);
}

/**
 * Moves the hips and the prints towards each other until each leg can hold its
 * shoe still from contact to lift-off. `footprints` plans from the charted
 * path, but the bodies are carried off it, so a print can end up out of reach
 * and the shoe would slide. Returns how far the hips sink over time.
 */
function settle(timeline: Timeline) {
  const cached = sinksOf.get(timeline);
  if (cached) return cached;
  const prints = footprints(timeline);
  const { events } = timeline;
  // The drag on every shoe standing at `t`, for a given sink of the hips.
  const posed = (t: number) => {
    const f = framesAt(timeline, t);
    const { facing } = ground(timeline, f);
    carry(timeline, f, t);
    const standing = ROLES.flatMap(who => (['L', 'R'] as const).flatMap(foot => {
      const { progress } = f[who].feet[foot], step = events[f.swinging]![who];
      const landed = step.foot === foot && !step.hold && progress === 1;
      if (step.foot === foot && !step.hold && progress > 0 && !landed) return [];
      return [{ who, foot, print: landed ? prints[who].steps[f.swinging]! : standingPrint(timeline, prints[who], who, foot, f.swinging) }];
    }));
    return (sink: number) => {
      const at = stances(f, facing, sink);
      return standing.map(s => ({ ...s, v: drag(at[s.who], f[s.who], s.who, s.foot) }));
    };
  };
  const sinking = () => {
    const need = Array.from({ length: Math.ceil(timeline.beats * RATE) + 1 }, (_, k) => {
      const drags = posed(Math.min(timeline.beats - 1e-6, k / RATE));
      const fits = (sink: number) => drags(sink).every(({ v }) => size(v) <= SLACK);
      if (fits(0)) return 0;
      const { rise } = framesAt(timeline, Math.min(timeline.beats - 1e-6, k / RATE)).man;
      let low = 0, high = SINK * (1 - .9 * rise);
      for (let k = 0; k < 5; k++) {
        const mid = (low + high) / 2;
        if (fits(mid)) high = mid; else low = mid;
      }
      return high;
    });
    // Reach full depth before it is needed, and ease in and out of it.
    const held = need.map((_, k) => Math.max(...need.slice(Math.max(0, k - 1), k + 2)));
    return held.map((_, k) => {
      let sum = 0, total = 0;
      for (let j = -3; j <= 3; j++) {
        const w = Math.exp(-((j / 1.5) ** 2) / 2);
        sum += w * held[clamp(k + j, 0, held.length - 1)]!;
        total += w;
      }
      return sum / total;
    });
  };
  let leans = Array.from({ length: Math.ceil(timeline.beats * RATE) + 1 }, (): Vec2 => ({ x: 0, y: 0 }));
  let sinks = sinking();
  for (let round = 0; round < ROUNDS; round++) {
    const pulls = new Map<Print, Vec2[]>();
    const pull = (print: Print, v: Vec2) => {
      const all = pulls.get(print);
      if (all) all.push(v); else pulls.set(print, [v]);
    };
    for (const [i, ev] of events.entries()) {
      const from = transferBeat(ev), to = events[i + 1] ? transferBeat(events[i + 1]!) : timeline.beats;
      for (let k = 0; k < CHECKS; k++) {
        const t = lerp(from, to - 1e-6, k / (CHECKS - 1));
        for (const { print, v } of posed(t)(sinkAt(sinks, t))) pull(print, size(v) > SLACK ? scale(v, 1 - SLACK / size(v)) : { x: 0, y: 0 });
      }
    }
    // A foot beside another moves with it, and so do partners who close together.
    for (const [i, ev] of events.entries()) {
      const pairs = ROLES.filter(who => (ev[who].closing || besides(ev)) && !ev[who].hold).flatMap(who =>
        [prints[who].steps[i]!, standingPrint(timeline, prints[who], who, ev[who].foot === 'L' ? 'R' : 'L', i)]);
      // The partners' inside feet keep the room they were given to step through.
      if (stepsThrough(ev)) pairs.push(...ROLES.filter(who => !ev[who].hold).map(who => prints[who].steps[i]!));
      const shared = pairs.flatMap(p => pulls.get(p) ?? []);
      for (const p of pairs) pulls.set(p, shared);
    }
    for (const [print, all] of pulls) print.toe = add(print.toe, scale(balance(all), PRINT_GAIN));
    // The bodies give way too, where both dancers' shoes pull the same way.
    const residual = leans.map((_, k) => {
      const t = Math.min(timeline.beats - 1e-6, k / RATE);
      const all = posed(t)(sinkAt(sinks, t));
      return scale(balance(all.map(({ v }) => v)), -1);
    });
    const spread = .25 * RATE;
    leans = leans.map((lean, k) => {
      let sum: Vec2 = { x: 0, y: 0 }, total = 0;
      for (let j = -6; j <= 6; j++) {
        const w = Math.exp(-((j / spread) ** 2) / 2);
        sum = add(sum, scale(residual[clamp(k + j, 0, residual.length - 1)]!, w));
        total += w;
      }
      return add(lean, scale(sum, BODY_GAIN / total));
    });
    leansOf.set(timeline, leans);
    swingsOf.delete(timeline);
    leadsOf.delete(timeline);
    if (round % 10 === 9) sinks = sinking();
  }
  steersOf.delete(timeline);
  sinksOf.set(timeline, sinks);
  return sinks;
}

function sinkAt(sinks: number[], t: number) {
  const x = t * RATE, k = Math.floor(x);
  const at = (j: number) => ({ x: sinks[clamp(j, 0, sinks.length - 1)]!, y: 0 });
  return spline(at(k - 1), at(k), at(k + 1), at(k + 2), x - k).x;
}

/** Share of the swing in which a closing foot arrives. In the video it lands about .2 beats before a wide step would. */
const CLOSES = .8;

/** Progress of the swinging feet at moment `t` of the step chart. */
function swingProgress(timeline: Timeline, f: Frames, t: number): number {
  const ev = timeline.events[f.swinging]!;
  const u = clamp((t - f.takeoff) / (transferBeat(ev) - f.takeoff), 0, 1);
  return glide(Math.min(1, u / (besides(ev) ? CLOSES : 1)));
}

const KNOTS = 10;
const steersOf = new WeakMap<Timeline, Map<number, Record<Role, Vec2[]>>>();

/** How far each swinging shoe must give way to the partner, at points along its swing. */
function detours(timeline: Timeline, f: Frames) {
  let cache = steersOf.get(timeline);
  if (!cache) steersOf.set(timeline, cache = new Map());
  const cached = cache.get(f.swinging);
  if (cached) return cached;
  const ev = timeline.events[f.swinging]!;
  const land = transferBeat(ev);
  const raw = Array.from({ length: KNOTS + 1 }, (_, k) => {
    const t = Math.min(lerp(f.takeoff, land, k / KNOTS), land - 1e-6);
    const at = framesAt(timeline, t);
    const { facing } = ground(timeline, at, swingProgress(timeline, at, t));
    carry(timeline, at, t);
    const targets = stances(at, facing);
    const shoes = ROLES.flatMap(who => (['L', 'R'] as const).map((foot): Shoe => {
      const { toe } = targets[who][foot];
      const free = Number(ev[who].foot === foot && !ev[who].hold && k > 0 && k < KNOTS);
      return { who, foot, free, toe: { x: toe.x, y: -toe.z }, heading: at[who].feet[foot].heading };
    }));
    return { shoes, heading: facing.couple };
  });
  const none = () => raw.map((): Vec2 => ({ x: 0, y: 0 }));
  let out = { man: none(), lady: none() };
  // Feet set apart together travel side by side, with nothing to go round.
  if (!stepsThrough(ev) && !ev.step.settles) for (let round = 0; round < 4; round++) {
    const parted = { man: none(), lady: none() };
    raw.forEach(({ shoes, heading }, k) => {
      const moved = shoes.map(s => ({ ...s, toe: s.free ? add(s.toe, out[s.who][k]!) : s.toe }));
      for (let pass = 0; pass < 4; pass++) separate(moved, heading, true);
      moved.forEach((s, n) => { if (s.free) parted[s.who][k] = sub(s.toe, shoes[n]!.toe); });
    });
    // Ease into and out of each detour, with none at either print.
    const smooth = (path: Vec2[]) => path.map((p, k) => k === 0 || k === KNOTS ? p
      : add(scale(p, .5), scale(add(path[k - 1]!, path[k + 1]!), .25)));
    out = { man: smooth(parted.man), lady: smooth(parted.lady) };
  }
  for (const who of ROLES) {
    // Go around, never along. On a step to the side the partner's shoes lie
    // on the path, and clearing them sideways would throw the foot ahead.
    const prints = footprints(timeline)[who];
    const way = sub(prints.steps[f.swinging]!.toe, standingPrint(timeline, prints, who, ev[who].foot, f.swinging).toe), far = len(way);
    const around = (p: Vec2) => far < .1 ? p : sub(p, scale(way, (p.x * way.x + p.y * way.y) / far ** 2));
    // Come back to the line of the step over its second half, so the foot
    // doesn't hook in as it lands.
    out[who] = out[who].map((p, k) => scale(around(p), smoothstep((KNOTS - k) / 6)));
  }
  cache.set(f.swinging, out);
  return out;
}

/** Steers each swinging shoe around the partner, after the legs have set its reach. */
function steer(timeline: Timeline, f: Frames, t: number, targets: ReturnType<typeof stances>) {
  const ev = timeline.events[f.swinging]!;
  const x = KNOTS * clamp((t - f.takeoff) / (transferBeat(ev) - f.takeoff), 0, 1);
  const k = Math.min(KNOTS - 1, Math.floor(x)), u = x - k;
  const paths = detours(timeline, f);
  for (const who of ROLES) {
    const at = (j: number) => paths[who][clamp(j, 0, KNOTS)]!;
    const shift = toWorld(spline(at(k - 1), at(k), at(k + 1), at(k + 2), u));
    const { ankle, ball, toe } = targets[who][ev[who].foot];
    ankle.add(shift);
    ball.add(shift);
    toe.add(shift);
  }
}

/** A step of the leader's, at the moment his shoe meets the floor. */
export interface Landing extends Print {
  foot: Foot;
  beat: number;
  count: string;
}

const landingsOf = new WeakMap<Timeline, Landing[]>();

/** Where each of the leader's shoes will land, as drawn rather than as charted. */
export function leaderLandings(timeline: Timeline): readonly Landing[] {
  let landings = landingsOf.get(timeline);
  if (!landings) {
    settle(timeline);
    const { steps } = footprints(timeline).man;
    landings = timeline.events.flatMap((ev, i) => ev.man.hold ? []
      : [{ ...steps[i]!, foot: ev.man.foot, beat: musicBeat(transferBeat(ev)), count: String(ev.step.count) }]);
    landingsOf.set(timeline, landings);
  }
  return landings;
}

/** Where event `i` sets a dancer's shoe down, as drawn. Undefined while that dancer holds. */
export function landedPrint(timeline: Timeline, i: number, who: Role): Print | undefined {
  settle(timeline);
  return timeline.events[i]![who].hold ? undefined : footprints(timeline)[who].steps[i];
}

/**
 * How far the steps run ahead of the music, in beats. The chart starts each
 * step on its count, but dancers arrive on the count: in the reference video
 * the feet land from .3 beats before the beat to .1 after it.
 */
export const ANTICIPATION = .7;
/** Beats over which the couple gets ahead of the music from a standing start. */
const PICKUP = 3.5;

/** The moment of the step chart that is danced at beat `t` of the music. */
export function stepClock(timeline: Timeline, t: number): number {
  return Math.min(timeline.beats, t + ANTICIPATION * smoothstep(t / PICKUP));
}

/** The beat of the music at which moment `at` of the step chart is danced. */
export function musicBeat(at: number): number {
  let low = Math.max(0, at - ANTICIPATION), high = at;
  for (let k = 0; k < 30; k++) {
    const mid = (low + high) / 2;
    if (mid + ANTICIPATION * smoothstep(mid / PICKUP) < at) low = mid; else high = mid;
  }
  return high;
}

/** The couple at beat `t` of the music. */
export function poseCouple(timeline: Timeline, t: number): CouplePose | undefined {
  const pose = poseStep(timeline, stepClock(timeline, t));
  if (!pose) return undefined;
  // Name the step the music is counting, as a caller would.
  const event = timeline.events[eventAt(timeline, t)]!;
  return { ...pose, event, u: clamp((t - event.t0) / (event.t1 - event.t0), 0, 1) };
}

/** The couple at moment `t` of the step chart. */
export function poseStep(timeline: Timeline, t: number): CouplePose | undefined {
  const i = eventAt(timeline, t);
  if (i < 0) return undefined;
  const ev = timeline.events[i]!;
  const u = clamp((t - ev.t0) / (ev.t1 - ev.t0), 0, 1);
  const f = frames(timeline, i, u);
  const sinks = settle(timeline);
  const { facing } = ground(timeline, f, swingProgress(timeline, f, t));
  carry(timeline, f, t);
  const targets = stances(f, facing, sinkAt(sinks, t));
  steer(timeline, f, t, targets);
  const { man: manStance, lady: ladyStance } = targets;
  const m = core(f.man, MAN, manStance);
  const l = core(f.lady, LADY, ladyStance, m);
  band(m, l);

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

  const arms = hold(m, l, MAN, LADY, f.man.sway);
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

