import { describe, expect, it } from 'vitest';
import { generateRoutine, routineTimeline } from '../model/routine';
import { LEVELS } from '../model/types';
import { buildTimeline } from './choreography';
import { JOINTS, LADY, lowering, MAN, poseCouple, TOE_HEIGHT, type Skeleton } from './pose';
import { transferBeat } from './swing';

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
        expect(high.head.y - mid.head.y).toBeGreaterThan(0.055);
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
          expect(angle).toBeGreaterThan(0.18);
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
