import { Line3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIGURES } from '../data/figures';
import { generateRoutine, routineTimeline } from '../model/routine';
import { LEVELS } from '../model/types';
import { buildTimeline, eventAt } from './choreography';
import { wrapAngle } from './geometry';
import { FOREFOOT, JOINTS, LADY, landedPrint, lowering, MAN, poseStep as poseCouple, TOE_HEIGHT, type Skeleton } from './pose';
import { frames, transferBeat } from './swing';
import { CLAVICLE_ROOT } from './torso';

// A fixed room keeps this walk the same when the viewer's floor is resized.
const timeline = routineTimeline(generateRoutine({ seed: 1, bars: 48, levels: LEVELS, room: { width: 20, depth: 13, margin: 0.8 } }));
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
        // Brief dips at step changes are fine; a collapsed body is not. The
        // lowest is hers at the end of a Closed Weave, at 0.579.
        expect(s.pelvis.y).toBeGreaterThan(0.57);
        expect(s.head.y - s.pelvis.y).toBeGreaterThan(0.5);
      }
    }
  });

  it('keeps the leader tall through lowering, rise and sway', () => {
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      // Measure forward pitch independently of the sideways sway and turn.
      const across = man.lClavicle.clone().sub(man.rClavicle);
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

  it('keeps both arm segments fixed from shoulder through wrist throughout the syllabus', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let beat = 0; beat <= tl.beats; beat += .125) {
        const { man, lady } = poseCouple(tl, beat)!;
        const where = `${figure.id} at ${beat}`;
        for (const [s, p] of [[man, MAN], [lady, LADY]] as const) {
          for (const side of ['l', 'r'] as const) {
            expect(s[`${side}Clavicle`].distanceTo(s[`${side}Shoulder`]), where).toBeCloseTo(p.shoulderHalf - CLAVICLE_ROOT, 6);
            const elbow = s[`${side}Elbow`];
            const wrist = s[`${side}Wrist`];
            expect(s[`${side}Shoulder`].distanceTo(elbow), where).toBeCloseTo(p.upperArm, 6);
            expect(elbow.distanceTo(wrist), where).toBeCloseTo(p.forearm, 6);
          }
        }
      }
    }
  });

  it('lets each follower elbow bend with her reach through the routine', () => {
    const poses = samples.map(t => poseCouple(timeline, t)!.lady);
    for (const side of ['l', 'r'] as const) {
      const angles = poses.map(lady => {
        const elbow = lady[`${side}Elbow`];
        const upper = lady[`${side}Shoulder`].clone().sub(elbow);
        const lower = lady[`${side}Wrist`].clone().sub(elbow);
        return upper.angleTo(lower);
      });
      expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(Math.PI / 180);
    }
  });

  it('keeps every shoulder down and broad while its clavicle follows the arm', () => {
    const swings: number[] = [];
    for (const t of samples) {
      const { man, lady } = poseCouple(timeline, t)!;
      for (const s of [man, lady]) {
        const left = s.lClavicle.clone().sub(s.rClavicle).normalize();
        const up = s.neck.clone().sub(s.chest).projectOnPlane(left).normalize();
        for (const [side, out] of [['l', 1], ['r', -1]] as const) {
          const bone = s[`${side}Shoulder`].clone().sub(s[`${side}Clavicle`]).normalize();
          const height = Math.asin(bone.dot(up)) * 180 / Math.PI;
          expect(height, `${side} at ${t}`).toBeLessThan(-.9);
          expect(height, `${side} at ${t}`).toBeGreaterThan(-4.1);
          const swing = Math.atan2(bone.dot(left.clone().cross(up)), out * bone.dot(left)) * 180 / Math.PI;
          expect(Math.abs(swing), `${side} at ${t}`).toBeLessThan(12.1);
          swings.push(swing);
        }
      }
    }
    expect(Math.max(...swings) - Math.min(...swings)).toBeGreaterThan(5);
  });

  it('holds both elbows wide, lifting the left one only as he sways right', () => {
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      const i = eventAt(timeline, t), ev = timeline.events[i]!;
      const { sway } = frames(timeline, i, (t - ev.t0) / (ev.t1 - ev.t0)).man;
      // His elbow follows the raised hands, as in the reference video.
      const raised = .22 * Math.max(0, -sway);
      const up = man.chest.clone().sub(man.pelvis).normalize();
      const left = man.lShoulder.clone().sub(man.rShoulder).normalize();
      const l = man.lElbow.clone().sub(man.lShoulder);
      const r = man.rElbow.clone().sub(man.rShoulder);
      expect(Math.abs(l.dot(up) - r.dot(up))).toBeLessThan(.04 + raised);
      expect(l.dot(up)).toBeGreaterThan(-.035);
      expect(l.dot(up)).toBeLessThanOrEqual(raised);
      expect(l.dot(left)).toBeGreaterThan(raised > .02 ? .17 : .25);
      expect(r.dot(left)).toBeLessThan(-0.26);
    }
  });

  it('keeps the follower’s right arm open with a rising forearm to the rendered wrist', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let beat = 0; beat <= tl.beats; beat += .125) {
        const { man, lady } = poseCouple(tl, beat)!;
        const where = `${figure.id} at ${beat}`;
        const across = man.lShoulder.clone().sub(man.rShoulder).normalize();
        const upper = lady.rElbow.clone().sub(lady.rShoulder);
        const lower = lady.rWrist.clone().sub(lady.rElbow);
        expect(upper.length(), where).toBeCloseTo(LADY.upperArm, 6);
        expect(lower.length(), where).toBeCloseTo(LADY.forearm, 6);
        // Her arm closes in a little as the hands rise.
        expect(upper.dot(across), where).toBeGreaterThan(.12);
        expect(lower.y, where).toBeGreaterThan(.07);
        expect(upper.angleTo(lower), where).toBeGreaterThan(Math.PI / 8);
        expect(lower.angleTo(lady.rPalm.fingers), where).toBeLessThan(.8);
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

  it('keeps the overlapping arms clear and the grip together through every figure', () => {
    const point = new Vector3(), nearest = new Vector3();
    function clearance(a: Line3, b: Line3) {
      let minimum = Infinity;
      for (let i = 0; i <= 16; i++) {
        a.at(i / 16, point);
        b.closestPointToPoint(point, true, nearest);
        minimum = Math.min(minimum, point.distanceTo(nearest));
      }
      return minimum;
    }
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (let beat = 0; beat <= tl.beats; beat += .125) {
        const { man, lady } = poseCouple(tl, beat)!;
        const where = `${figure.id} at ${beat}`;
        const sleeve = new Line3(man.rShoulder, man.rElbow);
        const support = new Line3(man.rElbow, man.rWrist);
        expect(clearance(sleeve, new Line3(lady.lWrist, lady.lElbow)), where).toBeGreaterThan(.075);
        expect(clearance(support, new Line3(lady.lElbow, lady.lShoulder)), where).toBeGreaterThan(.07);
        expect(clearance(new Line3(man.lElbow, man.lWrist), new Line3(lady.rElbow, lady.rWrist)), where)
          .toBeGreaterThan(.05);
        // The closed clasp keeps its wrist spacing and finger angle as it rolls.
        const gap = lady.rWrist.clone().sub(man.lWrist).dot(man.lPalm.normal);
        expect(gap, where).toBeCloseTo(.072, 5);
        expect(man.lPalm.normal.dot(lady.rPalm.normal), where).toBeCloseTo(1, 5);
        const his = man.lPalm.fingers.clone().projectOnPlane(man.lPalm.normal);
        const hers = lady.rPalm.fingers.clone().projectOnPlane(lady.rPalm.normal);
        expect(his.angleTo(hers), where).toBeCloseTo(.81, 5);
      }
    }
  });

  it('keeps the waists close while the follower extends through her upper back', () => {
    for (const t of samples) {
      const { man, lady } = poseCouple(timeline, t)!;
      const waistGap = lady.waist.distanceTo(man.waist);
      expect(waistGap).toBeLessThan(0.225);
      expect(lady.chest.distanceTo(man.chest)).toBeGreaterThan(waistGap + 0.06);
      const lumbar = lady.waist.clone().sub(lady.pelvis);
      const ribs = lady.chest.clone().sub(lady.waist);
      expect(lumbar.angleTo(ribs)).toBeGreaterThan(0.35);
    }
  });

  it('stands her to his right in closed hold', () => {
    let closed = 0;
    for (const t of samples) {
      const { man, lady, event } = poseCouple(timeline, t)!;
      if (event.positionFrom !== 'closed' || event.positionTo !== 'closed') continue;
      const next = timeline.events[timeline.events.indexOf(event) + 1];
      if (next && next.positionTo !== 'closed') continue;
      const right = man.rHip.clone().sub(man.lHip).setY(0).normalize();
      const offset = lady.pelvis.clone().sub(man.pelvis).dot(right);
      expect(offset, `at ${t}`).toBeGreaterThan(.11);
      expect(offset, `at ${t}`).toBeLessThan(.15);
      closed++;
    }
    expect(closed).toBeGreaterThan(200);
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
        expect(spread(drive)).toBeGreaterThan(.85);
        expect(middle.sub(drive.pelvis).setY(0).length()).toBeLessThan(0.13);
        expect(spread(close)).toBeLessThan(0.22);
      }
    }
  });

  it('closes his feet together with hers together ahead of them', () => {
    const start = poseCouple(natural, 0)!;
    const apart = (s: Skeleton) => s.lToe.clone().sub(s.rToe).setY(0).length();
    const ahead = ({ man, lady }: typeof start) => {
      const line = lady.pelvis.clone().sub(man.pelvis).setY(0).normalize();
      return Math.min(lady.lToe.dot(line), lady.rToe.dot(line)) - Math.max(man.lToe.dot(line), man.rToe.dot(line));
    };
    expect(apart(start.man)).toBeLessThan(.11);
    expect(apart(start.lady)).toBeLessThan(.11);
    let both = 0;
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (const ev of tl.events) {
        const pose = poseCouple(tl, transferBeat(ev))!;
        const closes = (['man', 'lady'] as const).filter(who => ev[who].closing && !ev[who].hold);
        for (const who of closes) expect(apart(pose[who]), `${figure.id} ${who} at ${ev.t0}`).toBeLessThan(.11);
        if (closes.length < 2) continue;
        both++;
        expect(ahead(pose), `${figure.id} at ${ev.t0}`).toBeGreaterThan(.05);
      }
    }
    expect(both).toBeGreaterThan(10);
  });

  // How far her shoe turns from pointing straight back at his, in degrees.
  const angleBetween = ({ man, lady }: { man: Skeleton; lady: Skeleton }, his: 'l' | 'r') => {
    const hers = his === 'l' ? 'r' : 'l';
    const yaw = (s: Skeleton, side: 'l' | 'r') => {
      const v = s[`${side}Toe`].clone().sub(s[`${side}Ankle`]);
      return Math.atan2(-v.z, v.x);
    };
    const turn = yaw(lady, hers) - yaw(man, his) - Math.PI;
    return Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI;
  };

  it('points the foot of the partner inside a turn ahead of the other partner’s', () => {
    // She steps back into the first half of each turn, and he into the second.
    for (const [figureId, direction] of [['naturalTurn', -1], ['reverseTurn', 1]] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const [i, inside] of [[1, 1], [4, -1]] as const) {
        const ev = tl.events[i]!;
        const angle = angleBetween(poseCouple(tl, transferBeat(ev))!, ev.man.foot === 'L' ? 'l' : 'r');
        expect(angle * direction * inside, `${figureId} step ${i + 1}`).toBeGreaterThan(12);
      }
    }
  });

  it('opens the feet into a V in promenade and steps through without treading on each other', () => {
    for (const figureId of ['chassePP', 'weaveFromPP'] as const) {
      const tl = buildTimeline([{ figureId: 'whisk', adjust: 0 }, { figureId, adjust: 0 }], natural.startMan);
      const through = tl.events[3]!;
      const pose = poseCouple(tl, transferBeat(through) + .2)!;
      expect(Math.abs(angleBetween(pose, 'r')), figureId).toBeGreaterThan(45);
      const { man, lady } = pose;
      const his = new Line3(man.rAnkle.clone().setY(0), man.rToe.clone().setY(0));
      const hers = new Line3(lady.lAnkle.clone().setY(0), lady.lToe.clone().setY(0));
      const on = new Vector3(), near = new Vector3();
      let gap = Infinity;
      for (let k = 0; k <= 16; k++) {
        his.closestPointToPoint(hers.at(k / 16, on), true, near);
        gap = Math.min(gap, on.distanceTo(near));
      }
      expect(gap, figureId).toBeGreaterThan(.07);
    }
  });

  const DEG = 180 / Math.PI;
  const across = (s: Skeleton, part: 'Hip' | 'Shoulder') => s[`l${part}`].clone().sub(s[`r${part}`]).setY(0);

  it('keeps the shoulders still through a preparation to the side', () => {
    const tl = buildTimeline([{ figureId: 'preparationStep', adjust: 0 }], natural.startMan);
    for (const who of ['man', 'lady'] as const) {
      const start = across(poseCouple(tl, 0)![who], 'Shoulder');
      for (const t of [.3, .6, 1, 1.4]) expect(across(poseCouple(tl, t)![who], 'Shoulder').angleTo(start) * DEG, `${who} at ${t}`).toBeLessThan(3);
    }
  });

  it('swings through a preparation without squatting, building speed into the forward step', () => {
    const tl = buildTimeline([{ figureId: 'preparationStep', adjust: 0 }, { figureId: 'naturalTurn', adjust: 0 }], natural.startMan);
    for (const who of ['man', 'lady'] as const) {
      const at = (t: number) => poseCouple(tl, t)![who];
      const height = at(0).pelvis.y, times = Array.from({ length: 16 }, (_, i) => .1 + i / 10);
      const drops = times.map(t => height - at(t).pelvis.y);
      expect(Math.max(...drops), `${who} dips between the feet`).toBeGreaterThan(.04);
      expect(Math.max(...drops), `${who} stays off the haunches`).toBeLessThan(.1);
      expect(height - at(.88).pelvis.y, `${who} swings up over the first foot`).toBeLessThan(.02);
      const speed = (from: number, to: number) => {
        let best = 0;
        for (let t = from; t < to; t += .05) best = Math.max(best, at(t + .05).pelvis.distanceTo(at(t).pelvis) / .05);
        return best;
      };
      expect(speed(2, 3), `${who} drives forward`).toBeGreaterThan(1.7 * speed(0, 1));
    }
  });

  it('moves the body first in a preparation, and lets the foot follow', () => {
    const tl = buildTimeline([{ figureId: 'preparationStep', adjust: 0 }, { figureId: 'naturalTurn', adjust: 0 }], natural.startMan);
    const at = (t: number) => poseCouple(tl, t)!;
    const centre = (t: number) => at(t).man.pelvis.clone().lerp(at(t).lady.pelvis, .5).setY(0);
    const pace = (t: number) => centre(t + .02).distanceTo(centre(t)) / .02;
    expect(pace(0), 'eases out of standing').toBeLessThan(.2);
    // From rest, and again from the weight change into the forward step.
    for (const [from, until, joint] of [[0, 1, 'lToe'], [1.5, 2.6, 'lToe']] as const) {
      const foot = at(from).man[joint].clone(), body = centre(from);
      let t = from;
      while (t < until && at(t).man[joint].distanceTo(foot) < .04) t += .02;
      expect(centre(t).distanceTo(body), `body gone by ${t.toFixed(2)}`).toBeGreaterThan(.08);
    }
    // The drive forward gathers pace all the way, without a stop for the leg to restart.
    const forward = (t: number) => (centre(t + .02).x - centre(t).x) / .02;
    for (let t = 1.6; t < 2.6; t += .1) expect(forward(t + .1), `at ${t.toFixed(1)}`).toBeGreaterThan(forward(t) - .06);
    expect(forward(2.6)).toBeGreaterThan(.75);
  });

  it('carries the body over the left foot, the right foot, then forward ahead of the foot in a preparation', () => {
    const tl = buildTimeline([{ figureId: 'preparationStep', adjust: 0 }, { figureId: 'naturalTurn', adjust: 0 }], natural.startMan);
    const at = (t: number) => poseCouple(tl, t)!.man;
    // He faces along x, so his left is -z.
    const over = (t: number, foot: 'l' | 'r') => Math.abs(at(t).pelvis.z - at(t)[`${foot}Ankle`].z);
    expect(Math.min(...[.8, .9, 1].map(t => over(t, 'l'))), 'over the left foot').toBeLessThan(.21);
    expect(at(.9).pelvis.z - at(0).pelvis.z, 'travels left').toBeLessThan(-.38);
    expect(Math.min(...[1.8, 1.9, 2].map(t => over(t, 'r'))), 'over the right foot').toBeLessThan(.24);
    const forward = (t: number, joint: 'pelvis' | 'lToe') => at(t)[joint].x - at(1.6)[joint].x;
    let t = 1.6;
    while (t < 2.6 && forward(t, 'pelvis') < .05) t += .02;
    expect(forward(t, 'lToe'), 'the foot follows').toBeLessThan(.05);
    expect(frames(tl, 3, 0).man.feet.L.support, 'the left foot takes the weight').toBeGreaterThan(.9);
  });

  it('moves each foot steadily with the body instead of darting ahead', () => {
    for (const figureId of ['naturalTurn', 'reverseTurn', 'closedChangeRF'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const who of ['man', 'lady'] as const) for (const toe of ['lToe', 'rToe'] as const) {
        const at = (t: number) => poseCouple(tl, t)![who][toe].clone().setY(0);
        for (let t = .1; t <= tl.beats; t += .05) {
          expect(at(t).distanceTo(at(t - .1)), `${figureId} ${who} ${toe} at ${t.toFixed(2)}`).toBeLessThan(.36);
        }
      }
    }
  });

  it('travels through each bar in one swell without a lurch', () => {
    const centre = (t: number) => { const { man, lady } = poseCouple(natural, t)!; return man.pelvis.clone().lerp(lady.pelvis, .5).setY(0); };
    const speeds = Array.from({ length: 26 }, (_, i) => centre(2.98 + i / 10).distanceTo(centre(3.02 + i / 10)) / .04);
    speeds.slice(1).forEach((v, i) => expect(Math.abs(v - speeds[i]!), `at ${3 + i / 10}`).toBeLessThan(.25));
  });

  it('turns both partners to back the line of dance by the end of the first half of a natural turn', () => {
    for (const who of ['man', 'lady'] as const) {
      const turned = across(poseCouple(natural, 3)![who], 'Hip').angleTo(across(poseCouple(natural, 0)![who], 'Hip'));
      expect(Math.abs(turned * DEG - 135), who).toBeLessThan(1);
      expect(across(poseCouple(natural, 3.5)![who], 'Hip').angleTo(across(poseCouple(natural, 3)![who], 'Hip')) * DEG, `${who} settles`).toBeLessThan(3);
    }
  });

  it('crosses each dancer’s own foot behind the other in a whisk', () => {
    const tl = buildTimeline([{ figureId: 'whisk', adjust: 0 }, { figureId: 'chassePP', adjust: 0 }], natural.startMan);
    const t = transferBeat(tl.events[2]!) + .25;
    for (const [who, behind, front] of [['man', 'l', 'r'], ['lady', 'r', 'l']] as const) {
      const s = poseCouple(tl, t)![who];
      const left = across(s, 'Hip').normalize(), ahead = left.clone().cross(new Vector3(0, 1, 0));
      const from = s[`${behind}Ankle`].clone().sub(s[`${front}Ankle`]);
      expect(from.dot(ahead), `${who} behind`).toBeLessThan(-.1);
      expect(from.dot(left) * (behind === 'l' ? 1 : -1), `${who} across`).toBeLessThan(.02);
    }
  });

  it('points his shoes diagonally to the wall and hers to the centre in promenade', () => {
    // He faces diagonally to the wall throughout, so the line of dance is 45° to his left.
    const start = { pos: { x: 0, y: 0 }, heading: -Math.PI / 4 };
    for (const enters of ['whisk', 'backWhisk', 'outsideChangePP'] as const) {
      const tl = buildTimeline([{ figureId: enters, adjust: 0 }, { figureId: 'chassePP', adjust: 0 }], start);
      const from = tl.events[2]!.man.bodyTo.heading;
      const points = (i: number, who: 'man' | 'lady') => wrapAngle(landedPrint(tl, i, who)!.heading - from) * DEG;
      expect(points(2, 'man'), `${enters} his`).toBeCloseTo(0, 0);
      expect(Math.abs(points(2, 'lady') - 90), `${enters} hers`).toBeLessThan(15);
      // Stepping through, both turn in towards the line of dance without passing it.
      expect(points(3, 'man'), `${enters} his through`).toBeGreaterThan(10);
      expect(points(3, 'man'), `${enters} his through`).toBeLessThan(45);
      expect(points(3, 'lady'), `${enters} hers through`).toBeGreaterThan(45);
      expect(points(3, 'lady'), `${enters} hers through`).toBeLessThan(80);
    }
  });

  it('opens the shoulders as well as the hips in promenade', () => {
    const tl = buildTimeline([{ figureId: 'whisk', adjust: 0 }, { figureId: 'chassePP', adjust: 0 }], natural.startMan);
    const angle = (t: number) => { const { man, lady } = poseCouple(tl, t)!; return across(man, 'Shoulder').angleTo(across(lady, 'Shoulder')) * DEG; };
    expect(angle(0)).toBeGreaterThan(150);
    expect(angle(3.5), 'closed toward the hold').toBeGreaterThan(90);
    expect(angle(3.5)).toBeLessThan(150);
  });

  it('bands his right thigh to her left as the feet move apart', () => {
    const gaps = samples.map(t => {
      const { man, lady } = poseCouple(timeline, t)!;
      return man.rKnee.distanceTo(lady.lKnee);
    }).sort((a, b) => a - b);
    expect(gaps[Math.floor(gaps.length * .9)]!).toBeLessThan(.27);
  });

  it('opens the second stride nearly as wide as the first', () => {
    for (const figureId of ['closedChangeRF', 'naturalTurn', 'reverseTurn', 'whisk'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      const widest = (who: 'man' | 'lady', from: number) => Math.max(...Array.from({ length: 31 }, (_, i) => {
        const s = poseCouple(tl, from + i / 50)![who];
        return s.rAnkle.clone().sub(s.lAnkle).setY(0).length();
      }));
      const man = widest('man', 1.3), lady = widest('lady', 1.3);
      expect(Math.max(man, lady), figureId).toBeGreaterThan(.82);
      // The partner on the inside of a turn covers less floor.
      expect(Math.min(man, lady), figureId).toBeGreaterThan(.65);
    }
  });

  it('strides into and out of a tight lock', () => {
    for (const figureId of ['backLock', 'turningLock', 'sideLock', 'backSideLock'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      const lock = tl.events.findIndex(e => e.step.count === '&');
      const spread = (t: number) => Math.max(...(['man', 'lady'] as const).map(who => {
        const s = poseCouple(tl, t)![who];
        return s.rAnkle.clone().sub(s.lAnkle).setY(0).length();
      }));
      const landing = (i: number) => spread(transferBeat(tl.events[i]!));
      expect(landing(lock - 1), figureId).toBeGreaterThan(.65);
      expect(landing(tl.events.length - 1), figureId).toBeGreaterThan(.7);
      expect(landing(lock), figureId).toBeLessThan(.36);
    }
  });

  it('sways gently, staying as near upright as the dancers in the reference video', () => {
    for (const [t, side] of [[2.4, -1], [5.3, 1]] as const) {
      const { man } = poseCouple(natural, t)!;
      const left = man.lHip.clone().sub(man.rHip).setY(0).normalize();
      const spine = man.chest.clone().sub(man.waist);
      const sway = side * Math.atan2(spine.dot(left), spine.y);
      expect(sway).toBeGreaterThan(.05);
      expect(sway).toBeLessThan(.26);
      // The hips don't fall back against the sway over the planted foot.
      const planted = side < 0 ? man.lToe : man.rToe;
      expect(side * man.pelvis.clone().sub(planted).dot(left)).toBeGreaterThan(0);
    }
  });

  it('swings the opposite shoulder into each forward drive', () => {
    const twist = (figureId: 'closedChangeLF' | 'closedChangeRF') =>
      frames(buildTimeline([{ figureId, adjust: 0 }], natural.startMan), 0, .6).man.twist;
    expect(twist('closedChangeLF') - twist('closedChangeRF')).toBeGreaterThan(.5);
  });

  it('turns the gaze out of promenade without a jump', () => {
    for (const figureId of ['chassePP', 'weaveFromPP'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const { t0 } of tl.events.slice(1)) {
        const a = poseCouple(tl, t0 - 1e-6)!, b = poseCouple(tl, t0 + 1e-6)!;
        for (const who of ['man', 'lady'] as const) {
          expect(a[who].headFront.distanceTo(b[who].headFront), `${figureId} ${who} at ${t0}`).toBeLessThan(.001);
        }
      }
    }
  });

  it('reaches through a soft knee before absorbing the weight and swinging across on two', () => {
    for (const figureId of ['naturalTurn', 'reverseTurn'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const offset of [0, 3]) {
        const drive = tl.events[offset]!;
        const contact = transferBeat(drive);
        const at = (t: number) => poseCouple(tl, t)!;
        for (const who of ['man', 'lady'] as const) {
          const side = drive[who].foot === 'L' ? 'l' : 'r';
          // The body arrives early, so the leg is longest just before contact.
          const knee = Math.min(...[0, .05, .1, .15, .2].map(d => flexion(at(contact - d)[who], side)));
          expect(knee).toBeGreaterThan(.1);
          expect(knee).toBeLessThan(.55);
          expect(flexion(at(contact + .25)[who], side)).toBeGreaterThan(knee + .3);
        }
        const centre = (t: number) => {
          const { man, lady } = at(t);
          return man.pelvis.clone().lerp(lady.pelvis, .5).setY(0);
        };
        expect(centre(offset + 1).distanceTo(centre(offset + 2))).toBeGreaterThan(.42);
      }
    }
  });

  it('travels through the crest and carries sway through the next low point', () => {
    const centre = (t: number) => {
      const { man, lady } = poseCouple(natural, t)!;
      return man.pelvis.clone().lerp(lady.pelvis, .5);
    };
    for (let i = 22; i < 40; i++) {
      const a = centre(i / 10), b = centre((i + 1) / 10);
      expect(a.clone().sub(b).setY(0).length()).toBeGreaterThan(.019);
      if (i >= 24 && i < 35) expect(b.y).toBeLessThan(a.y);
    }
    const sway = (t: number) => frames(natural, 3, t - 3).man.sway;
    expect(sway(3.45)).toBeLessThan(-.1);
    expect(sway(3.7)).toBeGreaterThan(.1);
    const before = sway(3.58) - sway(3.56);
    const after = sway(3.6) - sway(3.58);
    expect(Math.abs(before - after)).toBeLessThan(.001);
  });

  it('drives from bent knees, extends on rise and lowers late on three', () => {
    for (const who of ['man', 'lady'] as const) {
      const low = poseCouple(natural, 0.2)![who];
      const high = poseCouple(natural, 2.4)![who];
      const lowered = poseCouple(natural, 2.99)![who];
      expect(flexion(low, 'l')).toBeGreaterThan(flexion(high, 'l') + 0.17);
      expect(high.pelvis.y - low.pelvis.y).toBeGreaterThan(0.13);
      expect(high.head.y - lowered.head.y).toBeGreaterThan(0.06);
    }
  });

  it('keeps lifting through two and floats at the top of three in both roles', () => {
    for (const offset of [0, 3]) {
      for (const who of ['man', 'lady'] as const) {
        const at = (t: number) => poseCouple(natural, offset + t)![who];
        const low = at(0.54), mid = at(1.5), high = at(2.36);
        expect(high.pelvis.y - low.pelvis.y).toBeGreaterThan(0.18);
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

  it('absorbs the first transfer and closes with a nearly straight leg', () => {
    // The partners exchange forward and backward roles on the second half.
    for (const [who, offset] of [['man', 0], ['lady', 3]] as const) {
      const at = (t: number) => poseCouple(natural, offset + t)![who];
      expect(flexion(at(0.8), 'r')).toBeGreaterThan(0.75);
      const open = at(1.7);
      const passing = at(2.08);
      // The reference dancers draw the closing foot in with the leg at 170-180
      // degrees. A folded knee shortens the leg and stalls the foot.
      expect(flexion(passing, 'r')).toBeGreaterThan(flexion(open, 'r'));
      expect(flexion(passing, 'r')).toBeLessThan(.45);
      expect(at(2.4).pelvis.y).toBeGreaterThan(open.pelvis.y + 0.015);
    }
  });

  it('pushes the standing leg straight off one, stays straight to the top of three, then bends for the next step', () => {
    const DEG = 180 / Math.PI;
    // The step chart runs .7 beats ahead of the music, so count one and a half is at 1.2.
    const standing = (t: number, who: 'man' | 'lady') => {
      const s = poseCouple(natural, t)![who], next = poseCouple(natural, t + .03)![who];
      const moved = (k: 'l' | 'r') => s[`${k}Ankle`].distanceTo(next[`${k}Ankle`]);
      return flexion(s, moved('l') < moved('r') ? 'l' : 'r') * DEG;
    };
    for (const who of ['man', 'lady'] as const) {
      const bent = Math.max(...[.7, .8, .9, 1].map(t => standing(t, who)));
      expect(bent, `${who} loads on one`).toBeGreaterThan(35);
      expect(standing(1.6, who), `${who} has pushed straight by two`).toBeLessThan(25);
      for (const t of [1.9, 2.1, 2.3, 2.5]) expect(standing(t, who), `${who} at ${t}`).toBeLessThan(20);
      expect(standing(3.1, who), `${who} bends to drive again`).toBeGreaterThan(35);
    }
  });

  it('dances a chassé on straight legs from two to three', () => {
    const tl = buildTimeline([{ figureId: 'whisk', adjust: 0 }, { figureId: 'chassePP', adjust: 0 }], natural.startMan);
    for (const who of ['man', 'lady'] as const) for (const side of ['l', 'r'] as const) {
      for (let t = 4.75; t < 5.7; t += .05) {
        expect(flexion(poseCouple(tl, t)![who], side) * 180 / Math.PI, `${who} ${side} at ${t.toFixed(2)}`).toBeLessThan(27);
      }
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
          expect(Math.abs(angle - angles[i - 1]!), `${who} ${side} at ${i / 100}`).toBeLessThan(0.095);
          if (i + 1 < angles.length) expect(Math.abs(angles[i + 1]! - 2 * angle + angles[i - 1]!), `${who} ${side} at ${i / 100}`).toBeLessThan(0.035);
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
      expect(standing.pelvis.y - drive.pelvis.y).toBeGreaterThan(0.06);
      expect(flexion(drive, who === 'man' ? 'l' : 'r')).toBeGreaterThan(.25);
    }
  });

  it('keeps the supporting toe planted through the first drive and keeps each shoe in two rigid parts', () => {
    const start = poseCouple(natural, 0)!;
    for (const t of [0.2, 0.4, 0.6]) {
      const p = poseCouple(natural, t)!;
      expect(p.man.lToe.distanceTo(start.man.lToe)).toBeLessThan(0.008);
      expect(p.lady.rToe.distanceTo(start.lady.rToe)).toBeLessThan(0.008);
    }
    for (const t of samples) {
      const pose = poseCouple(timeline, t)!;
      for (const [s, p] of [[pose.man, MAN], [pose.lady, LADY]] as const) {
        const length = Math.hypot(p.foot - FOREFOOT, p.ankle - TOE_HEIGHT);
        for (const side of ['l', 'r'] as const) {
          expect(s[`${side}Ankle`].distanceTo(s[`${side}Ball`])).toBeCloseTo(length, 5);
          expect(s[`${side}Ball`].distanceTo(s[`${side}Toe`])).toBeCloseTo(FOREFOOT, 5);
        }
      }
    }
  });

  it('rises over a forefoot that stays flat, and tilts the whole shoe on a heel lead', () => {
    let steepest = 0, led = 0;
    for (const t of samples) {
      const pose = poseCouple(timeline, t)!;
      for (const [s, p] of [[pose.man, MAN], [pose.lady, LADY]] as const) for (const side of ['l', 'r'] as const) {
        const angle = (from: Vector3, to: Vector3) => Math.asin((from.y - to.y) / from.distanceTo(to));
        const heel = angle(s[`${side}Ankle`], s[`${side}Ball`]) - Math.atan2(p.ankle - TOE_HEIGHT, p.foot - FOREFOOT);
        const forefoot = angle(s[`${side}Ball`], s[`${side}Toe`]);
        expect(forefoot, `${side} at ${t}`).toBeCloseTo(Math.min(0, heel), 4);
        steepest = Math.max(steepest, heel);
        led = Math.min(led, heel);
      }
    }
    expect(steepest).toBeGreaterThan(.6);
    expect(led).toBeLessThan(-.08);
  });

  it('stands each foot on one spot from contact until the other lands', () => {
    const slides: { landing: number; standing: number }[] = [];
    for (const [i, ev] of timeline.events.entries()) {
      const next = timeline.events[i + 1];
      if (!next) continue;
      for (const who of ['man', 'lady'] as const) {
        const { foot, weight, hold } = ev[who];
        if (!weight || hold || next[who].foot === foot) continue;
        const contact = transferBeat(ev), loaded = contact + .26 * Math.min(1, ev.t1 - ev.t0);
        const slide = (from: number, to: number) => {
          const toes = Array.from({ length: 13 }, (_, k) =>
            poseCouple(timeline, from + (to - from) * k / 12)![who][foot === 'L' ? 'lToe' : 'rToe'].clone().setY(0));
          return Math.max(...toes.map(toe => toe.distanceTo(toes[0]!)));
        };
        slides.push({ landing: slide(contact, loaded), standing: slide(loaded, transferBeat(next)) });
      }
    }
    const at = (phase: 'landing' | 'standing', share: number) =>
      slides.map(s => s[phase]).sort((a, b) => a - b)[Math.floor(slides.length * share)]!;
    expect(at('standing', .9)).toBeLessThan(.012);
    expect(at('standing', .99)).toBeLessThan(.03);
    expect(at('landing', .9)).toBeLessThan(.035);
  });

  it('starts from the standing leg and loads both receiving feet together', () => {
    const start = poseCouple(natural, 0)!;
    const moving = poseCouple(natural, .08)!;
    for (const [who, foot] of [['man', 'rAnkle'], ['lady', 'lAnkle']] as const) {
      const travel = moving[who].pelvis.x - start[who].pelvis.x;
      expect(travel).toBeGreaterThan(moving[who][foot].x - start[who][foot].x);
    }
    for (const [i, ev] of natural.events.entries()) {
      const contact = transferBeat(ev);
      for (const [dt, weight] of [[0, 0], [.13, .5], [.26, 1]] as const) {
        const { man, lady } = frames(natural, i, contact + dt - ev.t0);
        expect(man.feet[ev.man.foot].support).toBeCloseTo(weight);
        expect(lady.feet[ev.lady.foot].support).toBeCloseTo(weight);
        expect(man.compression).toBe(lady.compression);
        for (const dancer of [man, lady]) {
          expect(dancer.feet.L.support + dancer.feet.R.support).toBeCloseTo(1);
        }
      }
    }
  });

  it('carries the body off the standing foot before the free foot passes it', () => {
    for (const figureId of ['naturalTurn', 'reverseTurn'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const i of [1, 4]) {
        const from = transferBeat(tl.events[i - 1]!), to = transferBeat(tl.events[i]!);
        for (const who of ['man', 'lady'] as const) {
          const free = tl.events[i]![who].foot === 'L' ? 'l' : 'r', standing = free === 'l' ? 'r' : 'l';
          const at = (u: number) => poseCouple(tl, from + (to - from) * u)![who];
          const arch = (s: Skeleton, side: 'l' | 'r') => s[`${side}Toe`].clone().lerp(s[`${side}Ankle`], .5);
          const way = at(1)[`${free}Toe`].clone().sub(at(0)[`${free}Toe`]).setY(0).normalize();
          let u = .02;
          while (u < 1 && arch(at(u), free).sub(at(u).pelvis).dot(way) < 0) u += .02;
          const led = at(u).pelvis.clone().sub(arch(at(u), standing)).dot(way);
          expect(led, `${figureId} ${i + 1} ${who}`).toBeGreaterThan(-.05);
        }
      }
    }
  });

  it('keeps his feet well apart on every step of a spin', () => {
    for (const figureId of ['naturalSpinTurn', 'underturnedSpinTurn'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const ev of tl.events.slice(3)) {
        const { man } = poseCouple(tl, transferBeat(ev) + .02)!;
        expect(man.lToe.clone().sub(man.rToe).setY(0).length(), `${figureId} ${ev.stepIndex + 1}`).toBeGreaterThan(.6);
      }
    }
  });

  it('rolls through the heel forward and delays heel lowering backward in both roles', () => {
    for (const figureId of ['naturalTurn', 'reverseTurn'] as const) {
      const tl = buildTimeline([{ figureId, adjust: 0 }], natural.startMan);
      for (const i of [0, 3]) {
        const step = tl.events[i]!;
        const contact = transferBeat(step);
        for (const [who, size] of [['man', MAN], ['lady', LADY]] as const) {
          const side = step[who].foot === 'L' ? 'l' : 'r';
          const pitch = (dt: number) => {
            const s = poseCouple(tl, contact + dt)![who];
            const v = s[`${side}Ball`].clone().sub(s[`${side}Ankle`]);
            return Math.atan2(-v.y, Math.hypot(v.x, v.z)) - Math.atan2(size.ankle - TOE_HEIGHT, size.foot - FOREFOOT);
          };
          const forward = (who === 'man') === (i === 0);
          const sign = forward ? -1 : 1;
          expect(sign * pitch(0)).toBeGreaterThan(.08);
          expect(sign * pitch(.1)).toBeGreaterThan(.04);
          expect(sign * pitch(.1)).toBeLessThan(sign * pitch(0));
          expect(Math.abs(pitch(.3))).toBeLessThan(.01);
          expect(pitch(1)).toBeGreaterThan(.05);
        }
      }
    }
  });

  it('lands every forward step on one with the heel, then holds the shoe still', () => {
    for (const figure of FIGURES) {
      const before = FIGURES.find(f => f.follows.includes(figure.id));
      const entries = [...(before ? [before.id] : []), figure.id].map(figureId => ({ figureId, adjust: 0 }));
      const tl = buildTimeline(entries, natural.startMan);
      for (const [i, e] of tl.events.entries()) {
        if (e.entryIndex !== entries.length - 1 || e.step.count !== '1') continue;
        for (const [who, size] of [['man', MAN], ['lady', LADY]] as const) {
          if (!/^[LR]F (diag )?fwd/.test(e.step[who])) continue;
          const side = e[who].foot === 'L' ? 'l' : 'r';
          const name = `${figure.id} step ${e.stepIndex + 1}, ${who}`;
          const at = (t: number) => poseCouple(tl, Math.min(t, tl.beats - 1e-6))![who];
          const contact = transferBeat(e);
          const landing = at(contact);
          const v = landing[`${side}Ball`].clone().sub(landing[`${side}Ankle`]);
          const pitch = Math.atan2(-v.y, Math.hypot(v.x, v.z)) - Math.atan2(size.ankle - TOE_HEIGHT, size.foot - FOREFOOT);
          expect(pitch, name).toBeLessThan(-.08);
          const next = tl.events[i + 1];
          const flat = at(contact + .3 * e.step.beats)[`${side}Toe`];
          const later = at(next ? transferBeat(next) : tl.beats)[`${side}Toe`];
          expect(Math.hypot(later.x - flat.x, later.z - flat.z), name).toBeLessThan(.03);
        }
      }
    }
  });

  it('keeps support on the standing foot during holds and unweighted touches', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      for (const [i, e] of tl.events.entries()) {
        const t = transferBeat(e);
        const before = poseCouple(tl, t - 1e-6)!;
        const after = poseCouple(tl, t + 1e-6)!;
        for (const who of ['man', 'lady'] as const) {
          if (e[who].weight) continue;
          const feet = frames(tl, i, .95)[who].feet;
          expect(feet[e[who].foot].support, figure.id).toBe(0);
          for (const toe of ['lToe', 'rToe'] as const) {
            expect(before[who][toe].distanceTo(after[who][toe]), figure.id).toBeLessThan(.001);
          }
        }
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
          // The heel peels once the body is leaving it, as the other foot passes.
          if (frame.feet[side].swing !== 0 || frame.feet[side === 'L' ? 'R' : 'L'].progress > .4) continue;
          const ankle = s[side === 'L' ? 'lAnkle' : 'rAnkle'];
          const ball = s[side === 'L' ? 'lBall' : 'rBall'];
          const angle = Math.atan2(ankle.y - ball.y, Math.hypot(ankle.x - ball.x, ankle.z - ball.z));
          lifts.push(angle - Math.atan2(p.ankle - TOE_HEIGHT, p.foot - FOREFOOT));
        }
      }
    }
    lifts.sort((a, b) => a - b);
    // A back step lowers through the toe, so allow brief lifts but not a
    // raised stance.
    expect(lifts[Math.floor(lifts.length / 2)]!).toBeLessThan(0.01);
    expect(lifts.filter((x) => x > 0.035).length / lifts.length).toBeLessThan(0.25);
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

  it('moves continuously into and out of held shapes', () => {
    for (const figure of FIGURES.filter(f => f.steps.some(s => s.beats > 1))) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      let previous = poseCouple(tl, 0)!;
      for (let i = 1; i <= tl.beats * 100; i++) {
        const pose = poseCouple(tl, i / 100)!;
        for (const who of ['man', 'lady'] as const) {
          expect(pose[who].head.distanceTo(previous[who].head), figure.id).toBeLessThan(.03);
          expect(Math.abs(pose[who].pelvis.y - previous[who].pelvis.y), figure.id).toBeLessThan(.012);
        }
        previous = pose;
      }
    }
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
        const loaded = poseCouple(natural, offset + 1)![who];
        // The foot still closing arrives under the hip with a softer knee.
        const closing = natural.events[offset + 2]![who].foot.toLowerCase();
        for (const side of ['l', 'r'] as const) {
          expect(flexion(top, side)).toBeLessThan(((side === closing ? 28 : 21) * Math.PI) / 180);
          expect(flexion(loaded, side)).toBeGreaterThan(flexion(top, side));
        }
      }
    }
  });

  it('extends the neck and varies the follower’s left head turn with shape', () => {
    const turns = [];
    for (const t of samples) {
      const { lady, man } = poseCouple(timeline, t)!;
      const spine = lady.chest.clone().sub(lady.waist).normalize();
      const across = lady.lShoulder.clone().sub(lady.rShoulder);
      const face = lady.headFront.clone().sub(lady.head).normalize();
      // The head is carried on beyond the ribs, along one line with the neck.
      const nape = lady.neck.clone().sub(lady.chest).normalize();
      expect(lady.neck.distanceTo(lady.chest)).toBeCloseTo(LADY.neck, 6);
      expect(lady.head.clone().sub(lady.neck).dot(nape)).toBeCloseTo(LADY.head, 6);
      const i = eventAt(timeline, t);
      const ev = timeline.events[i]!;
      if (frames(timeline, i, (t - ev.t0) / (ev.t1 - ev.t0)).lady.promenade > 0) continue;
      expect(nape.angleTo(spine)).toBeGreaterThan(.2);
      expect(face.dot(nape)).toBeCloseTo(0, 6);
      const forward = across.cross(nape).normalize();
      turns.push(face.angleTo(forward));
      const right = man.rShoulder.clone().sub(man.lShoulder).normalize();
      expect(lady.head.clone().sub(man.rShoulder).dot(right)).toBeGreaterThan(.025);
      expect(face.dot(nape.clone().cross(forward))).toBeGreaterThan(0);
    }
    expect(Math.max(...turns) - Math.min(...turns)).toBeGreaterThan(.15);
    expect(Math.min(...turns)).toBeGreaterThan(.16);
    expect(Math.max(...turns)).toBeLessThan(.7);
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

  it('turns both heads continuously across promenade entries and exits', () => {
    for (const figure of FIGURES) {
      const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], natural.startMan);
      if (!tl.events.some(e => e.positionFrom === 'promenade' || e.positionTo === 'promenade')) continue;
      let previous = poseCouple(tl, 0)!;
      for (let i = 1; i <= tl.beats * 100; i++) {
        const current = poseCouple(tl, i / 100)!;
        for (const who of ['man', 'lady'] as const) {
          const gaze = (s: Skeleton) => s.headFront.clone().sub(s.head);
          expect(gaze(current[who]).angleTo(gaze(previous[who])), `${figure.id} at ${i / 100}`).toBeLessThan(.1);
        }
        previous = current;
      }
    }
  });

  it('raises the clasp as he sways right, lowers it as he sways left, and varies the supporting bend with reach', () => {
    const bends = [];
    for (const t of samples) {
      const { man } = poseCouple(timeline, t)!;
      const up = man.chest.clone().sub(man.pelvis).normalize();
      const i = eventAt(timeline, t), ev = timeline.events[i]!;
      const { sway } = frames(timeline, i, (t - ev.t0) / (ev.t1 - ev.t0)).man;
      const above = man.lHand.clone().sub(man.head).dot(up);
      expect(above).toBeGreaterThan(-.2);
      expect(above).toBeLessThan(.32);
      if (sway < -.8) expect(above).toBeGreaterThan(.1);
      if (sway > .8) expect(above).toBeLessThan(0);
      const upper = man.rShoulder.clone().sub(man.rElbow);
      const lower = man.rWrist.clone().sub(man.rElbow);
      bends.push(upper.angleTo(lower));
      expect(lower.dot(up)).toBeGreaterThan(-.15);
    }
    expect(Math.max(...bends) - Math.min(...bends)).toBeGreaterThan(.1);
  });
});
