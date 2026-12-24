// Measure the solver's basic turns against real dancers. Run with Node 24+ from the repository root.
import './load.mjs';
import { readFileSync } from 'node:fs';
const { appendFigure, routineTimeline } = await import('../../src/model/routine.ts');
const { poseCouple, LADY, MAN } = await import('../../src/motion/pose.ts');

const reference = JSON.parse(readFileSync(new URL('reference.json', import.meta.url)));
const BPM = 88, STEP = .02, DEGREES = 180 / Math.PI;
// Lead in with a change, so the measured bars start from movement.
const passages = { 'Natural Turn': ['naturalTurn', 'closedChangeRF'], 'Reverse Turn': ['closedChangeRF', 'reverseTurn'] };

function landings(at, foot, beats, leg) {
  const speed = t => at(t + STEP)[foot].distanceTo(at(t)[foot]) / leg / (STEP * 60 / BPM);
  const found = [];
  let peak = 0;
  for (let t = 0; t < beats - STEP; t += STEP) {
    const v = speed(t);
    if (v > .6) peak = Math.max(peak, v);
    else { if (peak > 1.1) found.push(t); peak = 0; }
  }
  return found;
}

let outside = 0;
for (const [name, ids] of Object.entries(passages)) {
  const routine = ids.reduce((r, id) => appendFigure(r, id, undefined, { width: 40, depth: 30, margin: 1 }),
    { start: { pos: { x: 0, y: 0 }, heading: 0 }, entries: [] });
  const timeline = routineTimeline(routine);
  const skip = name === 'Reverse Turn' ? 3 : 1.5, end = skip === 3 ? 9 : 6;
  for (const [who, size] of [['man', MAN], ['lady', LADY]]) {
    const at = t => poseCouple(timeline, t)[who], leg = size.thigh + size.shin;
    const times = Array.from({ length: Math.round((end - skip) / STEP) }, (_, i) => skip + i * STEP);
    const late = ['lAnkle', 'rAnkle'].flatMap(foot => landings(at, foot, timeline.beats, leg))
      .filter(t => t > skip && t < end).map(t => t - Math.round(t));
    const heights = times.map(t => at(t).pelvis.y / leg);
    const tilts = times.map(t => { const s = at(t), v = s.lShoulder.clone().lerp(s.rShoulder, .5).sub(s.pelvis); return Math.acos(v.y / v.length()) * DEGREES; });
    const bends = [];
    for (const ev of timeline.events) {
      if (ev.t0 < skip || ev.t0 >= end || !/closes/.test(ev.step[who])) continue;
      const side = ev[who].foot === 'L' ? 'l' : 'r', s = at(ev.t0 - .1); // as the foot arrives
      bends.push(s[side + 'Knee'].clone().sub(s[side + 'Hip']).angleTo(s[side + 'Ankle'].clone().sub(s[side + 'Knee'])) * DEGREES);
    }
    const values = {
      landing: late, rise: [Math.max(...heights) - Math.min(...heights)], tilt: [Math.max(...tilts)], closing: bends,
      clasp: who === 'man' && name === 'Natural Turn' ? [Math.max(...times.map(t => (at(t).lHand.y - at(t).head.y) * 100))] : [],
    };
    console.log(`\n${name}, ${who}`);
    for (const [key, v] of Object.entries(values)) {
      if (!v.length) continue;
      const { label, range: [low, high], slack } = reference[key];
      const off = v.some(x => x < low - slack || x > high + slack);
      outside += off;
      console.log(`${off ? '!' : ' '} ${label.padEnd(44)} ${v.map(x => x.toFixed(2)).join(' ').padEnd(36)} dancers ${low} to ${high}`);
    }
  }
}
console.log(`\n${outside} outside the dancers' range.`);
