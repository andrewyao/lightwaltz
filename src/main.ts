import * as THREE from 'three';
import { getFigure } from './data/figures';
import { cueAt } from './data/lessons';
import { appendFigure, candidates, type Candidate, DEFAULT_ROOM, defaultStart, generateRoutine, levelsUpTo, routineState, routineTimeline, wallAt, type Routine } from './model/routine';
import { lodHeading } from './model/alignment';
import { alignmentName, type FigureId, type Level, type Role } from './model/types';
import type { Timeline } from './motion/choreography';
import { local } from './motion/geometry';
import { coupleFrame, dancerView, poseCouple, toWorld } from './motion/pose';
import { CameraRig, type CameraMode, type SavedCamera, type Subject } from './render/camera';
import { BALL_GOWN, DINNER_SUIT, Humanoid } from './render/humanoid';
import { createStage, drawFootprints } from './render/scene';
import { createCompass } from './ui/compass';
import { createGraphView } from './ui/graphView';
import { createLearn, type LearnerView } from './ui/learn';
import { WaltzBand } from './audio/waltz';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const room = DEFAULT_ROOM;
const stage = createStage($('stage'), room);
const rig = new CameraRig(stage.camera, stage.renderer.domElement);

const manBody = new Humanoid(DINNER_SUIT);
const ladyBody = new Humanoid(BALL_GOWN);
stage.scene.add(manBody, ladyBody);

const state = {
  routine: { start: defaultStart(room), entries: [] } as Routine,
  timeline: undefined as Timeline | undefined,
  beat: 0,
  playing: false,
  /** Playback pauses exactly here: a single step in Learn. */
  stopAt: undefined as number | undefined,
  tempo: 29,
  speed: 1,
  prints: true,
  printsFor: '',
  currentEntry: -1,
};

const levels = (): Level[] => levelsUpTo($<HTMLSelectElement>('maxLevel').value as Level);

// ------------------------------------------------------------------ routine

function setRoutine(r: Routine, keepBeat = false): void {
  state.routine = r;
  state.timeline = r.entries.length ? routineTimeline(r) : undefined;
  if (!keepBeat) state.beat = 0;
  state.beat = Math.min(state.beat, state.timeline?.beats ?? 0);
  state.stopAt = undefined;
  state.printsFor = '';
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

const side = $('side');
$('sideClose').addEventListener('click', () => side.classList.remove('open'));

const viewBar = $('viewBar');
const gearToggle = $('gearToggle');
function setMenuOpen(open: boolean): void {
  viewBar.classList.toggle('open', open);
  gearToggle.setAttribute('aria-expanded', String(open));
}
gearToggle.addEventListener('click', () => setMenuOpen(!viewBar.classList.contains('open')));
$('sideToggle').addEventListener('click', () => {
  side.classList.toggle('open');
  setMenuOpen(false);
});

const graphPanel = $('graphPanel');
$('graphToggle').addEventListener('click', () => {
  graphPanel.hidden = !graphPanel.hidden;
  setMenuOpen(false);
});
$('graphClose').addEventListener('click', () => {
  graphPanel.hidden = true;
});

$<HTMLInputElement>('showPrints').addEventListener('change', (e) => {
  state.prints = (e.target as HTMLInputElement).checked;
  stage.footprints.visible = state.prints;
  redraw = true;
});

const labels = $<HTMLInputElement>('showSteps');
labels.addEventListener('change', () => { $('hud').hidden = !labels.checked; });
const cameraMode = $<HTMLSelectElement>('cameraMode');
cameraMode.addEventListener('change', () => {
  rig.reset(subject, cameraMode.value as CameraMode);
  redraw = true;
});

let subject: Subject = { centre: new THREE.Vector3(), heading: 0, dancer: { head: new THREE.Vector3(), floor: new THREE.Vector3(), heading: 0 } };

// ------------------------------------------------------------------ transport

const band = new WaltzBand();
const beatsPerSecond = () => ((state.tempo * 3) / 60) * state.speed;

const playBtn = $<HTMLButtonElement>('play');
function setPlaying(p: boolean): void {
  state.playing = p;
  state.stopAt = undefined;
  band.reset();
  playBtn.textContent = p ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', p ? 'Pause' : 'Play');
}
/** Plays from here, or from the top once the routine has ended. */
function play(stopAt?: number): void {
  band.wake();
  if (state.timeline && state.beat >= state.timeline.beats) state.beat = 0;
  setPlaying(true);
  state.stopAt = stopAt;
}
playBtn.addEventListener('click', () => (state.playing ? setPlaying(false) : play()));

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
  state.stopAt = undefined;
  band.reset();
});
const tempo = $<HTMLInputElement>('tempo');
tempo.addEventListener('change', () => {
  state.tempo = Math.min(40, Math.max(10, Number(tempo.value) || 29));
  band.reset();
});
const speed = $<HTMLSelectElement>('speed');
function setSpeed(value: number): void {
  state.speed = value;
  speed.value = String(value);
  band.reset();
}
speed.addEventListener('change', () => setSpeed(Number(speed.value)));
$<HTMLInputElement>('music').addEventListener('change', (e) => {
  band.enabled = (e.target as HTMLInputElement).checked;
  band.reset();
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  // Space presses a focused button in the lesson panel.
  if (e.key === ' ' && e.target instanceof HTMLButtonElement && learnPanel.contains(e.target)) return;
  if (e.key === ' ') {
    e.preventDefault();
    playBtn.click();
  } else if (e.key === 'ArrowRight') jumpStep(1);
  else if (e.key === 'ArrowLeft') jumpStep(-1);
});

// ------------------------------------------------------------------ learn

interface Session {
  routine: Routine;
  beat: number;
  tempo: number;
  speed: number;
  camera: SavedCamera;
}

let session: Session | undefined;
let learner: LearnerView | undefined;
const learnPanel = $('learnPanel');
const learnToggle = $('learnToggle');
const compass = createCompass($('compass'), room);

function setLearner(view: LearnerView | undefined): void {
  learner = view;
  const presence = (role: Role) => (!view ? 'solid' : view.role === role ? view.self : view.partner);
  manBody.setPresence(presence('leader'));
  ladyBody.setPresence(presence('follower'));
  stage.guide.visible = !!view;
  state.printsFor = '';
  updateDancers(state.timeline);
  redraw = true;
}

function setLearning(on: boolean): void {
  $('stageWrap').classList.toggle('learning', on);
  learnPanel.hidden = !on;
  $('compass').hidden = !on;
  setMenuOpen(false);
}

const learn = createLearn(learnPanel, {
  load(routine, speedValue) {
    setPlaying(false);
    setRoutine(routine);
    setSpeed(speedValue);
  },
  view(view) {
    setLearner(view);
    rig.reset(subject, view.camera);
  },
  play,
  pause: () => setPlaying(false),
  faceForward: () => rig.faceForward(),
  exit() {
    if (!session) return;
    setPlaying(false);
    state.tempo = session.tempo;
    tempo.value = String(session.tempo);
    setSpeed(session.speed);
    state.beat = session.beat;
    setRoutine(session.routine, true);
    setLearner(undefined);
    rig.restore(session.camera);
    session = undefined;
    setLearning(false);
    learnToggle.focus();
  },
});

learnToggle.addEventListener('click', () => {
  if (session) return;
  setPlaying(false);
  session = { routine: state.routine, beat: state.beat, tempo: state.tempo, speed: state.speed, camera: rig.save() };
  side.classList.remove('open');
  graphPanel.hidden = true;
  setLearning(true);
  learn.open();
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
let redraw = true;

// Keep the procedural couple on stage until both skins are ready. Invalidate
// the cached beat so a paused first frame also gets the current pose.
import('./render/competition').then(module => module.loadCompetitionPair()).then(([leader, follower]) => {
  manBody.wear(leader);
  ladyBody.wear(follower);
  lastBeat = -1;
}).catch(error => console.warn('Using procedural dancers', error));

rig.controls.addEventListener('change', () => { redraw = true; });
stage.renderer.domElement.addEventListener('webglcontextrestored', () => { redraw = true; });

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  const tl = state.timeline;
  const playing = state.playing;

  if (tl && playing) {
    state.beat += dt * beatsPerSecond();
    const end = state.stopAt ?? tl.beats;
    if (state.beat >= end) {
      const whole = state.stopAt === undefined;
      state.beat = end;
      setPlaying(false);
      if (whole && session) learn.ended();
    } else band.update(state.beat, beatsPerSecond(), end);
  }
  if (document.activeElement !== scrub) scrub.value = String(state.beat);

  // Orbit damping can still move the camera while paused. Reuse the
  // posed meshes and skip both render passes until something changes.
  const changed = state.beat !== lastBeat || lastTimeline !== tl;
  if (changed) {
    lastBeat = state.beat;
    lastTimeline = tl;
    updateDancers(tl);
  }
  if (rig.update(subject, dt, playing)) redraw = true;
  if (session && tl) learn.update(tl, state.beat, state.playing);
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

/** Where the floor arrow lies from the learner, in metres. From outside, it sits clear of both bodies. */
const GUIDE = { fwd: 1.9, left: 1.1 };

function updateDancers(tl: Timeline | undefined): void {
  const pose = tl ? poseCouple(tl, Math.min(state.beat, tl.beats - 1e-6)) : undefined;
  for (const o of [manBody, ladyBody]) o.setPosed(!!pose);

  if (pose && tl) {
    const past = poseCouple(tl, Math.max(0, state.beat - 0.24)) ?? pose;
    manBody.updateCouple(ladyBody, pose, past, state.beat);
    const dancer = dancerView(pose, learner?.role ?? 'leader');
    subject = { ...coupleFrame(pose), dancer };

    if (pose.event.entryIndex !== state.currentEntry) {
      state.currentEntry = pose.event.entryIndex;
      const items = $('routine').children;
      for (let i = 0; i < items.length; i++) items[i]!.classList.toggle('current', i === state.currentEntry);
      items[state.currentEntry]?.scrollIntoView({ block: 'nearest' });
    }
    const focus = learner && { role: learner.role, next: cueAt(tl, state.beat)?.index };
    const printsFor = `${state.currentEntry} ${focus?.role} ${focus?.next}`;
    if (state.printsFor !== printsFor) {
      state.printsFor = printsFor;
      const from = tl.events.findIndex((e) => e.entryIndex === state.currentEntry);
      let to = from;
      while (to < tl.events.length && tl.events[to]!.entryIndex === state.currentEntry) to++;
      drawFootprints(stage.footprints, tl, from, to, focus);
    }
    if (learner) {
      const wall = wallAt(state.routine, pose.event.entryIndex);
      const body = { pos: { x: dancer.floor.x, y: -dancer.floor.z }, heading: dancer.heading };
      stage.guide.position.copy(toWorld(local(body, GUIDE.fwd, learner.camera === 'firstPerson' ? 0 : GUIDE.left), 0.012));
      stage.guide.rotation.y = lodHeading(wall);
      compass.update(learner.role, dancer, wall);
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
rig.reset(subject, 'orbit');
requestAnimationFrame(frame);

// Exposed for debugging and automated checks.
Object.assign(window, { lightwaltz: { state, setPlaying, band, rig, dancers: [manBody, ladyBody] } });
