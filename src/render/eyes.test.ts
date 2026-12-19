import { PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { generateRoutine, routineTimeline } from '../model/routine';
import { LEVELS } from '../model/types';
import { leaderLandings, poseCouple, toWorld } from '../motion/pose';
import { eyeFov, leaderView } from './eyes';

const timeline = routineTimeline(generateRoutine({ seed: 3, bars: 48, levels: LEVELS }));
const landings = leaderLandings(timeline);

it('marks where the leader’s shoe really lands', () => {
  const misses = landings.map(({ beat, foot, ball }) => {
    const toe = poseCouple(timeline, beat)!.man[foot === 'L' ? 'lToe' : 'rToe'];
    return Math.hypot(toe.x - ball.x, -toe.z - ball.y);
  }).sort((a, b) => a - b);
  expect(misses[Math.floor(misses.length * .9)]!).toBeLessThan(.04);
  expect(misses.at(-1)!).toBeLessThan(.1);
});

it.each([['wide', 16 / 9], ['phone', .5]])('keeps the next print in a %s view at every step', (_, aspect) => {
  const camera = new PerspectiveCamera(eyeFov(aspect), aspect, .05, 200);
  for (const { t0 } of timeline.events) {
    const next = landings.find(l => l.beat > t0);
    if (!next) continue;
    const view = leaderView(timeline, poseCouple(timeline, t0)!, t0);
    camera.position.copy(view.position);
    camera.up.copy(view.up);
    camera.lookAt(view.target);
    camera.updateMatrixWorld();
    const seen = toWorld(next.ball).project(camera);
    expect(Math.abs(seen.x), `across at ${t0}`).toBeLessThan(.95);
    expect(Math.abs(seen.y), `up at ${t0}`).toBeLessThan(.95);
    expect(seen.z).toBeLessThan(1);
  }
});

it('moves the gaze without jumps', () => {
  for (let t = .01; t < timeline.beats; t += .01) {
    const at = (beat: number) => leaderView(timeline, poseCouple(timeline, beat)!, beat);
    const a = at(t - .01), b = at(t);
    const turn = a.target.clone().sub(a.position).angleTo(b.target.clone().sub(b.position));
    expect(turn, `at ${t}`).toBeLessThan(.06);
  }
});
