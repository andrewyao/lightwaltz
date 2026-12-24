import { PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { generateRoutine, routineTimeline } from '../model/routine';
import { LEVELS } from '../model/types';
import { dir } from '../motion/geometry';
import { leaderLandings, musicBeat, poseCouple, toWorld } from '../motion/pose';
import { aim, behindView } from './camera';
import { leaderView } from './eyes';

const timeline = routineTimeline(generateRoutine({ seed: 1, bars: 48, levels: LEVELS }));
const landings = leaderLandings(timeline);

it('marks where the leader’s shoe really lands', () => {
  const misses = landings.map(({ beat, foot, toe: mark }) => {
    const toe = poseCouple(timeline, beat)!.man[foot === 'L' ? 'lToe' : 'rToe'];
    return Math.hypot(toe.x - mark.x, -toe.z - mark.y);
  }).sort((a, b) => a - b);
  expect(misses[Math.floor(misses.length * .9)]!).toBeLessThan(.04);
  expect(misses.at(-1)!).toBeLessThan(.1);
});

it.each([['wide', 16 / 9], ['phone', .5]])('keeps the next print in a %s view at every step', (_, aspect) => {
  const camera = new PerspectiveCamera(50, aspect, .05, 200);
  // Look as each step sets off, once the gaze has left the print before.
  for (const { t0: start } of timeline.events) {
    const t0 = musicBeat(start);
    const next = landings.find(l => l.beat > t0);
    if (!next) continue;
    aim(camera, leaderView(timeline, poseCouple(timeline, t0)!, t0, aspect));
    camera.updateMatrixWorld();
    const seen = toWorld(next.toe).project(camera);
    expect(Math.abs(seen.x), `across at ${t0}`).toBeLessThan(.95);
    expect(Math.abs(seen.y), `up at ${t0}`).toBeLessThan(.95);
    expect(seen.z).toBeLessThan(1);
  }
});

it('moves the gaze without jumps', () => {
  for (let t = .01; t < timeline.beats; t += .01) {
    const at = (beat: number) => leaderView(timeline, poseCouple(timeline, beat)!, beat, 1.5);
    const a = at(t - .01), b = at(t);
    const turn = a.target.clone().sub(a.position).angleTo(b.target.clone().sub(b.position));
    expect(turn, `at ${t}`).toBeLessThan(.06);
  }
});

it.each([['wide', 16 / 9], ['inset', 4 / 3], ['phone', .5]])('keeps both dancers in a %s view from behind the leader', (_, aspect) => {
  const camera = new PerspectiveCamera(50, aspect, .05, 200);
  for (let t = 0; t < timeline.beats; t += .25) {
    const pose = poseCouple(timeline, t)!;
    aim(camera, behindView(pose, aspect));
    camera.updateMatrixWorld();
    const facing = toWorld(dir(pose.manBody.heading));
    expect(pose.man.pelvis.clone().sub(camera.position).dot(facing), `behind at ${t}`).toBeGreaterThan(3);
    for (const body of [pose.man, pose.lady]) {
      for (const joint of ['head', 'lWrist', 'rWrist', 'lElbow', 'rElbow', 'lToe', 'rToe', 'lAnkle', 'rAnkle'] as const) {
        const seen = body[joint].clone().project(camera);
        expect(Math.abs(seen.x), `${joint} across at ${t}`).toBeLessThan(.95);
        expect(Math.abs(seen.y), `${joint} up at ${t}`).toBeLessThan(.95);
      }
    }
  }
});
