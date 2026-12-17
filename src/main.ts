import * as THREE from 'three';
import { getFigure } from './data/figures';
import { appendFigure, candidates, type Candidate, DEFAULT_ROOM, defaultStart, generateRoutine, levelsUpTo, routineState, routineTimeline, type Routine } from './model/routine';
import { alignmentName, type FigureId, type Level } from './model/types';
import type { Timeline } from './motion/choreography';
import { coupleFrame, poseCouple } from './motion/pose';
import { CAMERA_MODES, CameraRig, type CameraMode, type Subject } from './render/camera';
import { PRACTICE_DRESS, Humanoid, PRACTICE_SHIRT } from './render/humanoid';
import { createStage, drawFootprints } from './render/scene';
import { StickFigure } from './render/stick';
import { createGraphView } from './ui/graphView';
import { WaltzBand } from './audio/waltz';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const room = DEFAULT_ROOM;
const stage = createStage($('stage'), room);
const rig = new CameraRig(stage.camera, stage.renderer.domElement, room);

const manStick = new StickFigure(0x6fa8ff);
const ladyStick = new StickFigure(0xff7a8a);
const manBody = new Humanoid(PRACTICE_SHIRT);
const ladyBody = new Humanoid(PRACTICE_DRESS);
stage.scene.add(manStick, ladyStick, manBody, ladyBody);

type View = 'stick' | 'human' | 'both';

const state = {
  routine: { start: defaultStart(room), entries: [] } as Routine,
  timeline: undefined as Timeline | undefined,
  beat: 0,
  playing: false,
  tempo: 29,
  speed: 1,
  view: 'human' as View,
  prints: true,
  printsFor: -2,
  currentEntry: -1,
};

const levels = (): Level[] => levelsUpTo($<HTMLSelectElement>('maxLevel').value as Level);

// ------------------------------------------------------------------ routine

function setRoutine(r: Routine, keepBeat = false): void {
  state.routine = r;
  state.timeline = r.entries.length ? routineTimeline(r) : undefined;
  if (!keepBeat) state.beat = 0;
  state.beat = Math.min(state.beat, state.timeline?.beats ?? 0);
  state.printsFor = -2;
  state.currentEntry = -1;
  stage.footprints.clear();
  renderRoutineList();
  renderNextOptions();
  const scrub = $<HTMLInputElement>('scrub');
  scrub.max = String(state.timeline?.beats ?? 1);
}

function generate(): void {
  const seed = Number($<HTMLInputElement>('seed').value) || 1;
  const bars = Math.max(4, Number($<HTMLInputElement>('bars').value) || 32);
  setRoutine(generateRoutine({ seed, bars, levels: levels(), room }));
}

function entryBeats(r: Routine): number[] {
  let t = 0;
  return r.entries.map((e) => {
    const start = t;
    t += getFigure(e.figureId).steps.reduce((s, st) => s + st.beats, 0);
    return start;
  });
}

function renderRoutineList(): void {
  const list = $('routine');
  list.replaceChildren();
  const starts = entryBeats(state.routine);
  state.routine.entries.forEach((e, i) => {
    const f = getFigure(e.figureId);
    const li = document.createElement('li');
    li.innerHTML = `<span class="bar">${Math.floor(starts[i]! / 3) + 1}</span><span class="${e.corner ? 'corner' : ''}">${f.name}</span><span class="chip ${f.level}">${f.level[0]!.toUpperCase()}</span>`;
    li.title = e.corner ? 'Danced around a corner' : '';
    li.addEventListener('click', () => {
      state.beat = starts[i]!;
    });
    list.appendChild(li);
  });
  const total = state.timeline?.beats ?? 0;
  $('routineMeta').textContent = `${state.routine.entries.length} figures · ${Math.ceil(total / 3)} bars`;
}

function legalNext(): Set<FigureId> {
  return new Set(candidates(state.routine, levels(), room).map((c) => c.figure.id));
}

function renderNextOptions(): void {
  const select = $<HTMLSelectElement>('nextFigure');
  // Open with the usual starting figure; otherwise straight, on-floor options first.
  const rank = (c: Candidate) => (c.figure.id === 'naturalTurn' && !state.routine.entries.length ? -1 : 0) + (c.overshoot > 0 ? 2 : 0) + (c.adjust !== 0 ? 1 : 0);
  const opts = candidates(state.routine, levels(), room).sort((a, b) => rank(a) - rank(b));
  const seen = new Set<FigureId>();
  select.replaceChildren(
    ...opts
      .filter((c) => !seen.has(c.figure.id) && seen.add(c.figure.id))
      .map((c) => {
        const o = document.createElement('option');
        o.value = c.figure.id;
        o.textContent = `${c.figure.name}${c.corner ? ' (corner)' : ''}${c.overshoot > 0 ? ' ⚠ off floor' : ''}`;
        return o;
      }),
  );
  $<HTMLButtonElement>('addFigure').disabled = opts.length === 0;
  graph.update(state.routine.entries.at(-1)?.figureId, legalNext());
}

function add(id: FigureId): void {
  try {
    setRoutine(appendFigure(state.routine, id, levels(), room), true);
  } catch (err) {
    console.warn(err);
  }
}

const graph = createGraphView($('graph') as unknown as SVGSVGElement, $('details'), add);

$('generate').addEventListener('click', generate);
$('reroll').addEventListener('click', () => {
  $<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * 100000));
  generate();
});
$('maxLevel').addEventListener('change', renderNextOptions);
$('addFigure').addEventListener('click', () => add($<HTMLSelectElement>('nextFigure').value as FigureId));
$('undo').addEventListener('click', () => setRoutine({ ...state.routine, entries: state.routine.entries.slice(0, -1) }, true));
$('clear').addEventListener('click', () => setRoutine({ start: defaultStart(room), entries: [] }));

// ------------------------------------------------------------------ view

const graphPanel = $('graphPanel');
$('graphToggle').addEventListener('click', () => {
  graphPanel.hidden = !graphPanel.hidden;
});
$('graphClose').addEventListener('click', () => {
  graphPanel.hidden = true;
});

for (const b of $('viewMode').querySelectorAll<HTMLButtonElement>('button')) {
  b.addEventListener('click', () => {
    state.view = b.dataset.view as View;
    for (const o of $('viewMode').querySelectorAll('button')) o.classList.toggle('on', o === b);
  });
}
$<HTMLInputElement>('showPrints').addEventListener('change', (e) => {
  state.prints = (e.target as HTMLInputElement).checked;
  stage.footprints.visible = state.prints;
  redraw = true;
});

let subject: Subject = {
  centre: new THREE.Vector3(),
  heading: 0,
  manHead: new THREE.Vector3(0, 1.6, 0),
  manLook: new THREE.Vector3(1, 1.6, 0),
  ladyHead: new THREE.Vector3(0, 1.5, 0),
  ladyLook: new THREE.Vector3(-1, 1.5, 0),
};

const cameraButtons = new Map<CameraMode, HTMLButtonElement>();
for (const c of CAMERA_MODES) {
  const b = document.createElement('button');
  b.textContent = c.label;
  b.title = `${c.label} (${c.key})`;
  b.addEventListener('click', () => setCamera(c.mode));
  $('cameraBar').appendChild(b);
  cameraButtons.set(c.mode, b);
}
function setCamera(mode: CameraMode): void {
  redraw = true;
  rig.setMode(mode, subject);
  for (const [m, b] of cameraButtons) b.classList.toggle('on', m === mode);
}

// ------------------------------------------------------------------ transport

const band = new WaltzBand();
const beatsPerSecond = () => ((state.tempo * 3) / 60) * state.speed;

const playBtn = $<HTMLButtonElement>('play');
function setPlaying(p: boolean): void {
  state.playing = p;
  band.reset();
  playBtn.textContent = p ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', p ? 'Pause' : 'Play');
}
playBtn.addEventListener('click', () => {
  band.wake();
  if (state.timeline && state.beat >= state.timeline.beats) state.beat = 0;
  setPlaying(!state.playing);
});

function jumpStep(delta: number): void {
  const tl = state.timeline;
  if (!tl) return;
  setPlaying(false);
  const starts = tl.events.map((e) => e.t0);
  const eps = 1e-6;
  if (delta > 0) state.beat = starts.find((t) => t > state.beat + eps) ?? tl.beats;
  else state.beat = [...starts].reverse().find((t) => t < state.beat - eps) ?? 0;
}
$('stepBack').addEventListener('click', () => jumpStep(-1));
$('stepFwd').addEventListener('click', () => jumpStep(1));

const scrub = $<HTMLInputElement>('scrub');
scrub.addEventListener('input', () => {
  state.beat = Number(scrub.value);
  band.reset();
});
$<HTMLInputElement>('tempo').addEventListener('change', (e) => {
  state.tempo = Math.min(40, Math.max(10, Number((e.target as HTMLInputElement).value) || 29));
  band.reset();
});
$<HTMLSelectElement>('speed').addEventListener('change', (e) => {
  state.speed = Number((e.target as HTMLSelectElement).value);
  band.reset();
});
$<HTMLInputElement>('music').addEventListener('change', (e) => {
  band.enabled = (e.target as HTMLInputElement).checked;
  band.reset();
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === ' ') {
    e.preventDefault();
    playBtn.click();
  } else if (e.key === 'ArrowRight') jumpStep(1);
  else if (e.key === 'ArrowLeft') jumpStep(-1);
  else {
    const c = CAMERA_MODES.find((m) => m.key === e.key);
    if (c) setCamera(c.mode);
  }
});

// ------------------------------------------------------------------ frame

const hudFigure = $('hudFigure');
const hudStep = $('hudStep');
const clock = $('clock');

function updateHud(): void {
  const tl = state.timeline;
  const pose = tl ? poseCouple(tl, state.beat) : undefined;
  if (!tl || !pose) {
    hudFigure.textContent = 'Generate a routine to begin';
    hudStep.replaceChildren();
    clock.textContent = '';
    return;
  }
  const ev = pose.event;
  const f = getFigure(ev.figureId);
  const sub = state.routine.entries.slice(0, ev.entryIndex + 1);
  const align = routineState({ ...state.routine, entries: sub });
  hudFigure.innerHTML = `${f.name}<small>${f.level}</small>`;
  hudStep.innerHTML = `
    <span class="count">${ev.step.count}</span>
    <span class="man">Man · ${ev.step.man}</span>
    <span class="lady">Lady · ${ev.step.lady}</span>
    <span class="facts">${ev.step.footwork} · ${ev.positionTo}${ev.step.sway ? ` · sway ${ev.step.sway}` : ''} · figure ends ${alignmentName(align.alignment)}</span>`;
  const bar = Math.floor(state.beat / 3) + 1;
  clock.textContent = `bar ${bar} / ${Math.ceil(tl.beats / 3)} · beat ${((state.beat % 3) + 1).toFixed(1)}`;
}

let lastTime = performance.now();
let hudTimer = 0;
let lastBeat = -1;
let lastTimeline: Timeline | undefined;
let lastView: View | undefined;
let redraw = true;
rig.controls.addEventListener('change', () => { redraw = true; });
new ResizeObserver(() => { redraw = true; }).observe($('stage'));
stage.renderer.domElement.addEventListener('webglcontextrestored', () => { redraw = true; });

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  const tl = state.timeline;

  if (tl && state.playing) {
    state.beat += dt * beatsPerSecond();
    if (state.beat >= tl.beats) {
      state.beat = tl.beats;
      setPlaying(false);
    } else band.update(state.beat, beatsPerSecond());
  }
  if (document.activeElement !== scrub) scrub.value = String(state.beat);

  // Orbit damping can still move the camera while paused. Reuse the
  // posed meshes and skip both render passes until something changes.
  const changed = state.beat !== lastBeat || lastView !== state.view || lastTimeline !== tl;
  if (changed) {
    lastBeat = state.beat;
    lastView = state.view;
    lastTimeline = tl;
    updateDancers(tl);
  }
  rig.update(subject);
  if (changed || redraw) {
    stage.renderer.render(stage.scene, stage.camera);
    redraw = false;
  }
  hudTimer -= dt;
  if (changed && (hudTimer <= 0 || !state.playing)) {
    hudTimer = 0.05;
    updateHud();
  }
  requestAnimationFrame(frame);
}

function updateDancers(tl: Timeline | undefined): void {
  const pose = tl ? poseCouple(tl, Math.min(state.beat, tl.beats - 1e-6)) : undefined;
  const showStick = state.view !== 'human';
  const showHuman = state.view !== 'stick';
  for (const o of [manStick, ladyStick]) o.visible = !!pose && showStick;
  for (const o of [manBody, ladyBody]) o.visible = !!pose && showHuman;

  if (pose && tl) {
    if (showStick) {
      manStick.update(pose.man);
      ladyStick.update(pose.lady);
    }
    if (showHuman) {
      const past = poseCouple(tl, Math.max(0, state.beat - 0.24)) ?? pose;
      manBody.update(pose.man, pose.lady, past.man, state.beat);
      ladyBody.update(pose.lady, pose.man, past.lady, state.beat);
    }
    const { centre, heading } = coupleFrame(pose);
    const look = (head: THREE.Vector3, front: THREE.Vector3) => front.clone().sub(head).setY(0).normalize().multiplyScalar(3).add(head);
    subject = {
      centre,
      heading,
      manHead: pose.man.head,
      manLook: look(pose.man.head, pose.man.headFront),
      ladyHead: pose.lady.head,
      ladyLook: look(pose.lady.head, pose.lady.headFront),
    };

    if (pose.event.entryIndex !== state.currentEntry) {
      state.currentEntry = pose.event.entryIndex;
      const items = $('routine').children;
      for (let i = 0; i < items.length; i++) items[i]!.classList.toggle('current', i === state.currentEntry);
      items[state.currentEntry]?.scrollIntoView({ block: 'nearest' });
    }
    if (state.printsFor !== state.currentEntry) {
      state.printsFor = state.currentEntry;
      const from = tl.events.findIndex((e) => e.entryIndex === state.currentEntry);
      let to = from;
      while (to < tl.events.length && tl.events[to]!.entryIndex === state.currentEntry) to++;
      drawFootprints(stage.footprints, tl, from, to);
    }
  }
  stage.lightAt(subject.centre);
}

generate();
{
  const tl = state.timeline;
  const pose = tl ? poseCouple(tl, 0) : undefined;
  if (pose) Object.assign(subject, coupleFrame(pose));
}
setCamera('follow');
requestAnimationFrame(frame);

// Exposed for debugging and automated checks.
Object.assign(window, { lightwaltz: { state, setCamera, setPlaying, band } });
