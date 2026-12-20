/**
 * Poses both dancers at a beat of the timeline. Positions are in Three.js
 * world space: y is up, floor x is model x, floor z is minus model y.
 */
import type { Role } from '../model/types';
import { hold, type Palm } from './hold';
import { WAIST_HEIGHT } from './torso';
import { Vector3 } from 'three';
import { eventAt, type StepEvent, type Timeline } from './choreography';
import { add, clamp, EIGHTH, lerp, smoothstep, sub, type Body, type Vec2 } from './geometry';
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
  heelRadius: number;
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
  heelRadius: .034,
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
  heelRadius: .009,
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
  const base = toWorld(foot.pos, p.ankle);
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
  const pitch = flat + Math.max(0, rise - .02) * .48 + foot.pitch * (1 - rise) + (foot.swing > 0 ? foot.bend * 0.13 : 0);
  const toe = base.clone().addScaledVector(forward, p.foot);
  toe.y = TOE_HEIGHT;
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
  const clearance = lerp(0.41, 0.19, rise) - .08 * smoothstep(foot.pitch / .09);
  const blend = Math.max(0, clearance - Math.abs(required - pitch));
  // A heel lead can't gain reach by rolling up onto the toe.
  const roll = 1 - (1 - rise) * smoothstep((back - .36) / .35);
  const release = pitch + roll * (Math.max(0, required - pitch) + blend ** 2 / (4 * clearance));
  const cap = p===LADY ? .21 : .12;
  const angle = release < .84 ? release : .84 + cap * Math.tanh((release - .84) / cap);
  if (angle < flat) {
    toe.copy(base).addScaledVector(forward, length * Math.cos(angle));
    toe.y -= length * Math.sin(angle);
  } else {
    ankle.copy(toe).addScaledVector(forward, -length * Math.cos(angle));
    ankle.y += length * Math.sin(angle);
  }
  // Keep the heel edge on the floor through a heel lead and into flat
  // contact. The heel cap extends half a millimetre below the sole.
  const tilt = flat - angle;
  const heel = HEEL_OFFSET + Math.sign(tilt) * p.heelRadius;
  const floor = (p.ankle + HEEL_CAP) * Math.cos(tilt) + heel * Math.sin(tilt);
  const lift = Math.max(0, floor - ankle.y);
  ankle.y += lift;
  toe.y += lift;
  // Retain a narrow transition at contact. Switching abruptly from
  // a swinging leg to full reach would snap the knee straight.
  const horizontal = hip.clone().sub(ankle).setY(0);
  // As the foot passes under the hip at full rise, ease out the
  // requested knee fold instead of snapping to zero horizontal reach.
  const span = leg ** 2 - (hip.y - ankle.y) ** 2;
  const brush = .16 * foot.swing;
  const reach = brush > 0 && span < brush ** 2
    ? brush * Math.exp(.5 * (span / brush ** 2 - 1))
    : Math.sqrt(Math.max(0, span));
  const excess = horizontal.length() - reach;
  const ease = Math.min(reach, Math.hypot(.048, foot.swing * .27));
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
export function lowering(stride: number, leg: number): number {
  const half = Math.min(stride / (2 * leg), REACH * 0.9);
  return Math.max(0.08, 0.946 - Math.sqrt(REACH ** 2 - half ** 2));
}

interface FootTarget {
  forward: Vector3;
  ankle: Vector3;
  toe: Vector3;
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
  const hipLeft = leftOf(f.feet.L.heading);
  const leg = p.thigh + p.shin;
  const extension = 0.946 + 0.06 * f.rise - lowering(f.stride, leg) * f.compression;
  const pelvis = toWorld(f.body.pos, p.ankle + leg * extension + 0.076 * f.rise).add(travel);
  const lHip = pelvis.clone().addScaledVector(hipLeft, p.hipHalf);
  const rHip = pelvis.clone().addScaledVector(hipLeft, -p.hipHalf);
  const target = (hip: Vector3, foot: FootState) => ({
    ...footTargets(hip, foot, p, f.rise),

  });
  return { pelvis, left: hipLeft, lHip, rHip, L: target(lHip, f.feet.L), R: target(rHip, f.feet.R) };
}

function core(f: DancerFrame, p: Proportions, st: Stance, leader?: Core): Core {
  const hipLeft = leftOf(f.feet.L.heading);
  const heading = f.body.heading + f.twist;
  const forward = forwardOf(heading);
  const left = leftOf(heading);
  const { pelvis, lHip, rHip } = st;
  const legIK = (hip: Vector3, { ankle, toe }: FootTarget): [Vector3, Vector3, Vector3] => {
    // Let the foot swivel ahead of the knee. Guide the passing knee
    // under its own hip so the partners have room to bend past each other.
    const sideways = ankle.clone().sub(hip).dot(hipLeft);
    const direction = forwardOf(f.feet.L.heading);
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
    const outward = pelvis.clone().sub(leader.pelvis).setY(0).setLength(.198).applyAxisAngle(UP, -.22);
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
  ladyBody: Body;
  /** Progress through the current step, 0..1. */
  u: number;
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

function constrain(man: Stance, lady: Stance) {
  const left = man.left;
  const tracks = [[man.L, man.lHip, MAN], [lady.R, lady.rHip, LADY], [man.R, man.rHip, MAN], [lady.L, lady.lHip, LADY]] as const;
  const spread = man.L.ankle.clone().sub(man.R.ankle).dot(left);
  const gap = .096 + .065*smoothstep((spread-.22)/.68);
  const centre = man.pelvis.clone().lerp(lady.pelvis,.5).dot(left);
  const x = tracks.map(([t],i)=>t.ankle.dot(left)-centre+(i-1.5)*gap);
  const lane = x.map((v,i) => {
    for(let j=0;j<i;j++) v=Math.min(v,Math.max(0,x[j]!));
    for(let j=i+1;j<4;j++) v=Math.max(v,Math.min(0,x[j]!));
    return v;
  });
  tracks.forEach(([{ankle,toe,forward},hip,p],i)=>{
    const shift=lane[i]!-x[i]!;
    const prev = ankle.distanceToSquared(hip);
    ankle.addScaledVector(left,shift);
    toe.addScaledVector(left,shift);
    const diff=ankle.distanceToSquared(hip)-prev;
    const length = toe.distanceTo(ankle);
    const height = hip.y - Math.sqrt((hip.y-ankle.y)**2-diff);
    const max = TOE_HEIGHT + length*Math.sin(p===LADY?1.05:.96);
    const min = p.ankle + .004;
    if(ankle.y>=min && toe.y<TOE_HEIGHT+.0001){
      ankle.y=lerp(ankle.y,clamp(height,min,max),smoothstep((ankle.y-min)/.02));
      toe.copy(ankle).addScaledVector(forward,Math.sqrt(length**2-(ankle.y-TOE_HEIGHT)**2)).setY(TOE_HEIGHT);
    }
  });
}

function tracks(man: DancerFrame, lady: DancerFrame) {
  const yaw = Math.atan2(lady.body.pos.y - man.body.pos.y, lady.body.pos.x - man.body.pos.x) + .36;
  const turn = Math.sin((man.feet.L.heading+man.feet.R.heading)/2-yaw);
  const heading = yaw + clamp(Math.asin(turn),-.04,.04)*(1-smoothstep((Math.abs(turn)-.1)/.55));
  const x = -Math.sin(heading), y = Math.cos(heading);
  const lateral = (foot: FootState) => x * foot.pos.x + y * foot.pos.y;
  const place = (foot: FootState, at: number, yaw: number) => {
    const delta = at - lateral(foot);
    foot.pos = { x: foot.pos.x + x * delta, y: foot.pos.y + y * delta };
    const pos = (yaw===heading?man:lady).body.pos;
    const fwd = ((foot.pos.x-pos.x)*y - (foot.pos.y-pos.y)*x)*side*.78 + .007 * smoothstep(foot.pitch/.09)*(yaw===heading?1:-1);
    foot.pos.x-=y*fwd;
    foot.pos.y+=x*fwd;
    foot.heading = yaw;
  };
  const a = (lateral(man.feet.L) + lateral(lady.feet.R)) / 2;
  const b = (lateral(man.feet.R) + lateral(lady.feet.L)) / 2;
  const mid = (x*(man.body.pos.x+lady.body.pos.x) + y*(man.body.pos.y+lady.body.pos.y))/2;
  const centre = mid + clamp((a+b)/2-mid,-.17,.17) - .09*man.sway*man.rise;
  const side = smoothstep((a-b-.19)/.75);
  const width = Math.max(.102, (a-b)/2 + .18 * side);
  const half = .051 + .033*side;
  place(man.feet.L, centre + width + half, heading);
  place(lady.feet.R, centre + width - half, heading + Math.PI);
  place(man.feet.R, centre - width + half, heading);
  place(lady.feet.L, centre - width - half, heading + Math.PI);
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
  tracks(f.man, f.lady);
  const manStance = stance(f.man, MAN, travel);
  const ladyStance = stance(f.lady, LADY, travel);

  constrain(manStance, ladyStance);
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
    ladyBody: f.lady.body,
    u,
  };
}

/** The couple's centre on the floor and the man's facing, for cameras. */
export function coupleFrame(pose: CouplePose): { centre: Vector3; heading: number } {
  const centre = pose.man.pelvis.clone().lerp(pose.lady.pelvis, 0.5).setY(0);
  return { centre, heading: pose.manBody.heading };
}

export interface DancerView {
  /** Eye level. */
  head: Vector3;
  floor: Vector3;
  /** The body's facing. The head turns away from it in a ballroom hold. */
  heading: number;
}

export function dancerView(pose: CouplePose, role: Role): DancerView {
  const [skeleton, body] = role === 'leader' ? [pose.man, pose.manBody] : [pose.lady, pose.ladyBody];
  return { head: skeleton.head.clone(), floor: toWorld(body.pos), heading: body.heading };
}

