import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIGURES } from '../data/figures';
import { generateRoutine, routineTimeline } from '../model/routine';
import { LEVELS } from '../model/types';
import { buildTimeline, eventAt } from './choreography';
import { joinedHands, JOINTS, LADY, lowering, MAN, poseCouple, LEFT_ELBOW, RIGHT_ELBOW, TOE_HEIGHT, type Skeleton } from './pose';
import { frames, transferBeat } from './swing';

const timeline = routineTimeline(generateRoutine({ seed: 3, bars: 48, levels: LEVELS }));
const natural = buildTimeline([{ figureId: 'naturalTurn', adjust: 0 }], { pos: { x: 0, y: 0 }, heading: 0 });
const samples = Array.from({ length: 400 }, (_, i) => (i / 400) * timeline.beats);

function flexion(s: Skeleton, side: 'l' | 'r') {
  const knee = s[`${side}Knee`];
  return knee.clone().sub(s[`${side}Hip`]).angleTo(s[`${side}Ankle`].clone().sub(knee));
}

describe('pose', () => {
  it('produces finite joints throughout a routine', () => {
    for (const t of samples) {
      const p = poseCouple(timeline, t)!;
      for (const s of [p.man, p.lady]) for (const j of JOINTS) expect(Number.isFinite(s[j].x + s[j].y + s[j].z), `${j} at ${t}`).toBe(true);
    }
  });

  it('keeps limb lengths', () => {
    const check = (s: Skeleton, thigh: number, shin: number) => {
      expect(s.lHip.distanceTo(s.lKnee)).toBeCloseTo(thigh, 3);
      expect(s.rKnee.distanceTo(s.rAnkle)).toBeCloseTo(shin, 3);
    };
    for (const t of samples) {
      const p = poseCouple(timeline, t)!;
      check(p.man, MAN.thigh, MAN.shin);
      check(p.lady, LADY.thigh, LADY.shin);
    }
  });

  it('keeps feet on the floor and bodies upright', () => {
    for (const t of samples) {
      const p = poseCouple(timeline, t)!;
      for (const s of [p.man, p.lady]) {
        expect(Math.min(s.lAnkle.y, s.rAnkle.y)).toBeLessThan(0.2);
        expect(s.lToe.y).toBeGreaterThanOrEqual(0);
        // Someone is always standing: at least one toe touches the floor.
        expect(Math.min(s.lToe.y, s.rToe.y), `toes at ${t}`).toBeLessThan(0.04);
        // Brief dips at step changes are fine; a collapsed body is not.
        expect(s.pelvis.y).toBeGreaterThan(0.6);
        expect(s.head.y - s.pelvis.y).toBeGreaterThan(0.5);
      }
    }
  });

  it('keeps the leader tall through lowering, rise and sway', () => {
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      // Measure forward pitch independently of the sideways sway and turn.
      const across = man.lShoulder.clone().sub(man.rShoulder);
      const forward = across.cross(new Vector3(0, 1, 0)).normalize();
      const waist = man.waist.clone().sub(man.pelvis);
      const ribs = man.chest.clone().sub(man.waist);
      const neck = man.head.clone().sub(man.chest);
      expect(waist.dot(forward)).toBeCloseTo(0, 5);
      expect(ribs.dot(forward)).toBeLessThanOrEqual(0);
      expect(ribs.dot(forward)).toBeGreaterThan(-0.03);
      expect(neck.angleTo(ribs)).toBeLessThan(0.04);
      expect(man.headFront.y).toBeGreaterThan(man.head.y);
    }
  });

  it('carries both elbow angles rigidly with the leader’s shoulders through turns and sway', () => {
    const frame = (s: Skeleton) => {
      const x = s.lShoulder.clone().sub(s.rShoulder).normalize();
      const y = s.chest.clone().sub(s.pelvis).normalize();
      const z = x.clone().cross(y);
      return [s.lElbow, s.lHand, s.rElbow, s.rHand].flatMap(joint => {
        const offset = joint.clone().sub(s.chest);
        return [x.dot(offset), y.dot(offset), z.dot(offset)];
      });
    };
    const rest = frame(poseCouple(timeline, 0)!.man);
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      for (const side of ['l', 'r'] as const) {
        const elbow = man[`${side}Elbow`];
        const upper = man[`${side}Shoulder`].clone().sub(elbow);
        const lower = man[`${side}Hand`].clone().sub(elbow);
        expect(upper.angleTo(lower)).toBeCloseTo(side === 'l' ? LEFT_ELBOW : RIGHT_ELBOW, 6);
        expect(upper.length()).toBeCloseTo(MAN.upperArm, 6);
        expect(lower.length()).toBeCloseTo(MAN.forearm, 6);
      }
      frame(man).forEach((v, i) => expect(v).toBeCloseTo(rest[i]!, 6));
    }
  });

  it('lets each follower elbow bend with her reach through the routine', () => {
    const poses = samples.map(t => poseCouple(timeline, t)!.lady);
    for (const side of ['l', 'r'] as const) {
      const angles = poses.map(lady => {
        const elbow = lady[`${side}Elbow`];
        const upper = lady[`${side}Shoulder`].clone().sub(elbow);
        const lower = lady[`${side}Hand`].clone().sub(elbow);
        return upper.angleTo(lower);
      });
      expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(Math.PI / 180);
    }
  });

  it('holds both elbows wide and just below the moving shoulder line', () => {
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      const up = man.chest.clone().sub(man.pelvis).normalize();
      const left = man.lShoulder.clone().sub(man.rShoulder).normalize();
      const l = man.lElbow.clone().sub(man.lShoulder);
      const r = man.rElbow.clone().sub(man.rShoulder);
      expect(l.dot(up)).toBeCloseTo(r.dot(up), 6);
      expect(l.dot(up)).toBeGreaterThan(-0.02);
      expect(l.dot(up)).toBeLessThanOrEqual(0);
      expect(l.dot(left)).toBeGreaterThan(0.18);
      expect(r.dot(left)).toBeLessThan(-0.18);
    }
  });

  it('keeps the follower’s right arm open with a rising forearm to the rendered wrist', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let beat = 0; beat <= tl.beats; beat += .125) {
        const { man, lady } = poseCouple(tl, beat)!;
        const where = `${figure.id} at ${beat}`;
        const grip = joinedHands(man);
        const across = man.lShoulder.clone().sub(man.rShoulder).normalize();
        const upper = lady.rElbow.clone().sub(lady.rShoulder);
        const lower = grip.hers.clone().sub(lady.rElbow);
        expect(upper.length(), where).toBeCloseTo(LADY.upperArm, 6);
        expect(lower.length(), where).toBeCloseTo(LADY.forearm - .055, 6);
        expect(upper.dot(across), where).toBeGreaterThan(.16);
        expect(lower.y, where).toBeGreaterThan(.08);
        expect(upper.angleTo(lower), where).toBeGreaterThan(Math.PI / 8);
        expect(lower.angleTo(grip.rise), where).toBeLessThan(Math.PI / 3);
      }
    }
  });

  it('keeps the leader’s arms underneath the follower’s across the syllabus', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let beat = 0; beat <= tl.beats; beat += 0.125) {
        const { man, lady } = poseCouple(tl, beat)!;
        const where = `${figure.id} at ${beat}`;
        expect(lady.lElbow.y - man.rElbow.y, where).toBeGreaterThan(0.05);
        expect(lady.rElbow.y - man.lElbow.y, where).toBeGreaterThan(0.04);
        // The overlapping parts on the supporting side run in opposite directions.
        const midpoint = (a: number, b: number) => (a + b) * 0.5;
        expect(midpoint(man.rShoulder.y, man.rElbow.y), where).toBeLessThan(midpoint(lady.lHand.y, lady.lElbow.y));
        expect(midpoint(man.rElbow.y, man.rHand.y), where).toBeLessThan(midpoint(lady.lElbow.y, lady.lShoulder.y));
        expect(man.lHand.distanceTo(lady.rHand), where).toBeLessThan(0.001);
      }
    }
  });

  it('keeps the waists close while the follower extends through her upper back', () => {
    for (const t of samples) {
      const { man, lady } = poseCouple(timeline, t)!;
      const waistGap = lady.waist.distanceTo(man.waist);
      expect(waistGap).toBeLessThan(0.225);
      expect(lady.chest.distanceTo(man.chest)).toBeGreaterThan(waistGap + 0.09);
      const lumbar = lady.waist.clone().sub(lady.pelvis);
      const ribs = lady.chest.clone().sub(lady.waist);
      expect(lumbar.angleTo(ribs)).toBeGreaterThan(0.35);
    }
  });

  it('joins the hold: hands meet and stay near the partner', () => {
    for (const t of samples) {
      const p = poseCouple(timeline, t)!;
      expect(p.man.lHand.distanceTo(p.lady.rHand)).toBeLessThan(0.001);
      expect(p.man.pelvis.distanceTo(p.lady.pelvis)).toBeLessThan(0.55);
    }
  });

  it('reaches a full stride in both directions and collects on three', () => {
    for (const offset of [0, 3]) {
      for (const who of ['man', 'lady'] as const) {
        const drive = poseCouple(natural, offset + 0.6)![who];
        const close = poseCouple(natural, offset + 2.7)![who];
        const spread = (s: Skeleton) => s.rAnkle.clone().sub(s.lAnkle).setY(0).length();
        const middle = drive.rAnkle.clone().lerp(drive.lAnkle, 0.5);
        expect(spread(drive)).toBeGreaterThan(1.12);
        expect(middle.sub(drive.pelvis).setY(0).length()).toBeLessThan(0.1);
        expect(spread(close)).toBeLessThan(0.22);
      }
    }
  });

  it('drives from bent knees, extends on rise and lowers late on three', () => {
    for (const who of ['man', 'lady'] as const) {
      const low = poseCouple(natural, 0.48)![who];
      const high = poseCouple(natural, 2.4)![who];
      const lowered = poseCouple(natural, 2.99)![who];
      expect(flexion(low, 'l')).toBeGreaterThan(flexion(high, 'l') + 0.3);
      expect(high.pelvis.y - low.pelvis.y).toBeGreaterThan(0.13);
      expect(high.head.y - lowered.head.y).toBeGreaterThan(0.06);
    }
  });

  it('keeps lifting through two and floats at the top of three in both roles', () => {
    for (const offset of [0, 3]) {
      for (const who of ['man', 'lady'] as const) {
        const at = (t: number) => poseCouple(natural, offset + t)![who];
        const low = at(0.54), mid = at(1.5), high = at(2.36);
        expect(high.pelvis.y - low.pelvis.y).toBeGreaterThan(0.21);
        expect(high.head.y - mid.head.y).toBeGreaterThan(0.04);
        expect(high.head.y - at(2.2).head.y).toBeLessThan(0.01);
        expect(high.head.y - at(2.5).head.y).toBeLessThan(0.015);
        expect(Math.min(high.lAnkle.y, high.rAnkle.y)).toBeGreaterThan(Math.min(low.lAnkle.y, low.rAnkle.y) + 0.06);
      }
    }
  });

  it('carries the fall into the next stride without a stop at the bar line', () => {
    for (const who of ['man', 'lady'] as const) {
      const height = (t: number) => poseCouple(natural, t)![who].pelvis.y;
      const before = height(2.95) - height(3);
      const after = height(3) - height(3.05);
      expect(before).toBeGreaterThan(0.01);
      expect(after).toBeGreaterThan(0.01);
      expect(Math.abs(before - after)).toBeLessThan(0.003);
    }
  });

  it('gives syncopated steps one continuous rise and keeps the hesitation low', () => {
    for (const figureId of ['chassePP', 'turningLock'] as const) {
      const bar = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      const height = (t: number) => poseCouple(bar, t)!.man.pelvis.y;
      for (let i = 6; i < 23; i++) expect(height((i + 1) / 10)).toBeGreaterThan(height(i / 10));
    }
    const hesitation = buildTimeline([{ figureId: 'hesitationChange', adjust: 0 }], natural.startMan);
    const peak = poseCouple(hesitation, 2.36)!.man;
    expect(peak.pelvis.y).toBeLessThan(poseCouple(natural, 2.36)!.man.pelvis.y - 0.08);
    // Weight stays on the RF; the LF closes with only the toe touching.
    expect(peak.rAnkle.y).toBeLessThan(0.12);
    expect(peak.lToe.y).toBeLessThan(TOE_HEIGHT + 0.01);
    expect(peak.lAnkle.y).toBeGreaterThan(peak.rAnkle.y + 0.02);
  });

  it('absorbs the first transfer and folds the free knee during collection', () => {
    // The partners exchange forward and backward roles on the second half.
    for (const [who, offset] of [['man', 0], ['lady', 3]] as const) {
      const at = (t: number) => poseCouple(natural, offset + t)![who];
      expect(flexion(at(0.8), 'r')).toBeGreaterThan(0.75);
      const open = at(1.7);
      const passing = at(2.08);
      expect(flexion(passing, 'r')).toBeGreaterThan(flexion(open, 'r') + 0.2);
      expect(flexion(passing, 'r')).toBeGreaterThan(flexion(passing, 'l') + 0.1);
      expect(at(2.4).pelvis.y).toBeGreaterThan(open.pelvis.y + 0.015);
    }
  });

  it('avoids knee lock and sudden straightening throughout a turn', () => {
    // A long stride moves the knees quickly. A snap shows up as a jump
    // in their angular velocity between consecutive samples.
    for (const who of ['man', 'lady'] as const) {
      for (const side of ['l', 'r'] as const) {
        const angles = Array.from({ length: natural.beats * 100 + 1 }, (_, i) => flexion(poseCouple(natural, i / 100)![who], side));
        angles.forEach((angle, i) => {
          // Straight at the top of the rise, but never locked back.
          expect(angle).toBeGreaterThan(0.06);
          if (i === 0) return;
          expect(Math.abs(angle - angles[i - 1]!), `${who} ${side} at ${i / 100}`).toBeLessThan(0.06);
          if (i + 1 < angles.length) expect(Math.abs(angles[i + 1]! - 2 * angle + angles[i - 1]!), `${who} ${side} at ${i / 100}`).toBeLessThan(0.03);
        });
      }
    }
  });

  it('lowers further to take a longer stride', () => {
    for (const p of [MAN, LADY]) {
      const leg = p.thigh + p.shin;
      expect(lowering(1.18, leg)).toBeGreaterThan(lowering(1.0, leg) + 0.04);
      expect(lowering(0.3, leg)).toBeLessThan(lowering(1.0, leg));
    }
    for (const who of ['man', 'lady'] as const) {
      const standing = poseCouple(natural, 0)![who];
      const drive = poseCouple(natural, 0.6)![who];
      expect(standing.pelvis.y - drive.pelvis.y).toBeGreaterThan(0.24);
      for (const side of ['l', 'r'] as const) expect(flexion(drive, side)).toBeGreaterThan(0.3);
    }
  });

  it('keeps the supporting toe planted through the first drive and rolls rigid feet', () => {
    const start = poseCouple(natural, 0)!;
    for (const t of [0.2, 0.4, 0.6]) {
      const p = poseCouple(natural, t)!;
      expect(p.man.lToe.distanceTo(start.man.lToe)).toBeLessThan(0.001);
      expect(p.lady.rToe.distanceTo(start.lady.rToe)).toBeLessThan(0.001);
    }
    for (const t of samples) {
      const pose = poseCouple(timeline, t)!;
      for (const [s, p] of [[pose.man, MAN], [pose.lady, LADY]] as const) {
        const length = Math.hypot(p.foot, p.ankle - TOE_HEIGHT);
        expect(s.lAnkle.distanceTo(s.lToe)).toBeCloseTo(length, 5);
        expect(s.rAnkle.distanceTo(s.rToe)).toBeCloseTo(length, 5);
      }
    }
  });

  it('keeps the supporting heel down while lowered', () => {
    const lifts: number[] = [];
    for (let t = 0; t < timeline.beats; t += 1 / 16) {
      const i = eventAt(timeline, t);
      const ev = timeline.events[i]!;
      const f = frames(timeline, i, (t - ev.t0) / (ev.t1 - ev.t0));
      const pose = poseCouple(timeline, t)!;
      for (const [s, p, frame] of [[pose.man, MAN, f.man], [pose.lady, LADY, f.lady]] as const) {
        if (frame.rise > 0.05) continue;
        for (const side of ['L', 'R'] as const) {
          if (frame.feet[side].swing !== 0) continue;
          const ankle = s[side === 'L' ? 'lAnkle' : 'rAnkle'];
          const toe = s[side === 'L' ? 'lToe' : 'rToe'];
          const angle = Math.atan2(ankle.y - toe.y, Math.hypot(ankle.x - toe.x, ankle.z - toe.z));
          lifts.push(angle - Math.atan2(p.ankle - TOE_HEIGHT, p.foot));
        }
      }
    }
    lifts.sort((a, b) => a - b);
    // A trailing heel releases at full stride and a back step lowers
    // through the toe, so allow brief lifts but not a raised stance.
    expect(lifts[Math.floor(lifts.length / 2)]!).toBeLessThan(0.005);
    expect(lifts.filter((x) => x > 0.035).length / lifts.length).toBeLessThan(0.15);
  });

  it('turns the shoulders ahead of the hips and carries speed across count two', () => {
    const p = poseCouple(natural, 1)!;
    for (const s of [p.man, p.lady]) {
      const across = s.lShoulder.clone().sub(s.rShoulder).setY(0);
      expect(across.angleTo(s.lHip.clone().sub(s.rHip))).toBeGreaterThan(0.1);
    }
    const before = poseCouple(natural, 0.99)!.man.pelvis;
    const after = poseCouple(natural, 1.01)!.man.pelvis;
    expect(after.sub(before).setY(0).length()).toBeGreaterThan(0.005);
  });

  it('keeps all joints continuous at step boundaries and weight transfers', () => {
    for (const ev of timeline.events) {
      for (const t of [ev.t0, transferBeat(ev)]) {
        const a = poseCouple(timeline, t - 1e-6)!;
        const b = poseCouple(timeline, t + 1e-6)!;
        for (const who of ['man', 'lady'] as const) {
          const jump = Math.max(...JOINTS.map(j => a[who][j].distanceTo(b[who][j])));
          expect(jump, `${who} at ${t}`).toBeLessThan(0.001);
        }
      }
    }
  });
});

describe('held shapes', () => {
  const lunge = buildTimeline(
    [
      { figureId: 'sideLock', adjust: 0 },
      { figureId: 'rightLunge', adjust: 0 },
    ],
    { pos: { x: 0, y: 0 }, heading: 0 },
  );
  const step = lunge.events.find((e) => e.figureId === 'rightLunge')!;
  const at = (beat: number) => poseCouple(lunge, step.t0 + beat)!.man;

  it('reaches the lunge within one beat and holds it still', () => {
    const early = at(1.1);
    const late = at(1.5);
    expect(early.pelvis.distanceTo(late.pelvis)).toBeLessThan(0.01);
    expect(early.lAnkle.distanceTo(late.lAnkle)).toBeLessThan(0.01);
    expect(early.rAnkle.distanceTo(late.rAnkle)).toBeLessThan(0.01);
  });

  it('keeps the hips low and the feet apart through the hold', () => {
    const held = at(1.5);
    const standing = poseCouple(natural, 0)!.man;
    expect(held.pelvis.y).toBeLessThan(standing.pelvis.y - 0.15);
    expect(held.lAnkle.distanceTo(held.rAnkle)).toBeGreaterThan(0.7);
  });

  it('poses every figure with finite joints', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let t = 0; t <= tl.beats; t += 0.1) {
        const p = poseCouple(tl, t)!;
        for (const j of JOINTS) {
          expect(Number.isFinite(p.man[j].y) && Number.isFinite(p.lady[j].x), figure.id).toBe(true);
        }
      }
    }
  });
});

describe('rise and hold', () => {
  it('straightens the knees at the top of the rise', () => {
    for (const offset of [0, 3]) {
      for (const who of ['man', 'lady'] as const) {
        const top = poseCouple(natural, offset + 2.5)![who];
        const low = poseCouple(natural, offset + 0.6)![who];
        for (const side of ['l', 'r'] as const) {
          expect(flexion(top, side)).toBeLessThan((20 * Math.PI) / 180);
          expect(flexion(low, side)).toBeGreaterThan(flexion(top, side));
        }
      }
    }
  });

  it('extends the follower’s neck through sway with a small left head turn', () => {
    for (const t of samples) {
      const { lady } = poseCouple(timeline, t)!;
      const spine = lady.chest.clone().sub(lady.waist).normalize();
      const across = lady.lShoulder.clone().sub(lady.rShoulder);
      const face = lady.headFront.clone().sub(lady.head).normalize();
      expect(lady.neck.clone().sub(lady.chest).dot(spine)).toBeCloseTo(LADY.neck, 6);
      expect(lady.head.clone().sub(lady.neck).dot(spine)).toBeCloseTo(LADY.head, 6);
      const i = eventAt(timeline, t);
      const ev = timeline.events[i]!;
      if (frames(timeline, i, (t - ev.t0) / (ev.t1 - ev.t0)).lady.promenade > 0) continue;
      expect(face.dot(spine)).toBeCloseTo(0, 6);
      const forward = across.cross(spine).normalize();
      expect(face.angleTo(forward)).toBeCloseTo(Math.PI / 12, 6);
      expect(face.dot(spine.clone().cross(forward))).toBeGreaterThan(0);
    }
  });

  it('looks down the shared travel line in promenade and turns smoothly back into hold', () => {
    for (const figureId of ['chassePP', 'weaveFromPP', 'wing'] as const) {
      const tl = buildTimeline([{ figureId: 'whisk', adjust: 0 }, { figureId, adjust: 0 }],
        { pos: { x: 0, y: 0 }, heading: 2.9 });
      const drive = tl.events[3]!.man;
      const from = drive.bodyFrom.pos, to = drive.bodyTo.pos;
      const direction = new Vector3(to.x - from.x, 0, from.y - to.y).normalize();
      for (const who of ['man', 'lady'] as const) {
        const look = (t: number) => {
          const dancer = poseCouple(tl, t)![who];
          return dancer.headFront.clone().sub(dancer.head).normalize();
        };
        for (const t of [3.2, 3.5, 4]) {
          expect(look(t).setY(0).normalize().dot(direction)).toBeCloseTo(1, 6);
        }
        let previous = look(2);
        for (let i = 201; i <= 510; i++) {
          const gaze = look(i / 100);
          expect(gaze.angleTo(previous)).toBeLessThan(.1);
          previous = gaze;
        }
      }
    }
  });

  it('keeps the clasp on the open forearm line and the supporting arm near level', () => {
    for (const t of samples) {
      const { man, lady } = poseCouple(timeline, t)!;
      const upper = man.lShoulder.clone().sub(man.lElbow);
      const forearm = joinedHands(man).his.sub(man.lElbow);
      expect(upper.angleTo(forearm)).toBeCloseTo(LEFT_ELBOW, 6);
      expect(LEFT_ELBOW).toBeGreaterThan(Math.PI / 2);
      expect(RIGHT_ELBOW).toBeGreaterThan(Math.PI / 2);
      expect(lady.lElbow.y).toBeCloseTo(Math.max(lady.lShoulder.y, man.rElbow.y + .055), 5);
    }
  });
});
