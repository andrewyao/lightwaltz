import { getFigure } from '../data/figures';
import { cueAt, figureName, lessonRoutine, LESSONS, plainStep, type Lesson } from '../data/lessons';
import type { Routine } from '../model/routine';
import type { Role } from '../model/types';
import { eventAt, type Timeline } from '../motion/choreography';
import type { CameraMode } from '../render/camera';
import type { Presence } from '../render/humanoid';
import { loadProgress, saveProgress } from './progress';

export type Stage = 'watch' | 'step' | 'dance';

export interface LearnerView {
  role: Role;
  camera: CameraMode;
  self: Presence;
  partner: Presence;
}

/** What the lessons need from the viewer. */
export interface LearnHost {
  /** Show a routine from its first beat, paused. */
  load(routine: Routine, speed: number): void;
  view(view: LearnerView): void;
  /** Play to `stopAt`, or to the end. Starts again from the top at the end. */
  play(stopAt?: number): void;
  pause(): void;
  faceForward(): void;
  exit(): void;
}

export interface Learn {
  open(): void;
  /** Called every frame while the panel is open. */
  update(timeline: Timeline, beat: number, playing: boolean): void;
  /** The routine played through to its end. */
  ended(): void;
}

type LearnCamera = Exclude<CameraMode, 'orbit'>;

const CAMERAS: Record<LearnCamera, { label: string; self: Presence; partner: Presence; hint: string }> = {
  demo: { label: 'Both dancers', self: 'solid', partner: 'solid', hint: 'Drag to see the couple from another side.' },
  follow: { label: 'Follow along', self: 'solid', partner: 'ghost', hint: 'You are behind your dancer, so their left is your left. The gold print is where your next step lands.' },
  // At the eyes, the partner would fill the view.
  firstPerson: { label: 'First person', self: 'eyes', partner: 'hidden', hint: 'The gold arrow points along the line of dance. Drag to look around.' },
};

interface StageSpec {
  label: string;
  /** The first camera is the default. */
  cameras: readonly [LearnCamera, ...LearnCamera[]];
  speed: number;
  /** The step card, with one step played at a time. */
  instructions: boolean;
  play: string;
}

const STAGES: Record<Stage, StageSpec> = {
  watch: { label: 'Watch', cameras: ['demo'], speed: 0.75, instructions: false, play: 'Play' },
  step: { label: 'Step through', cameras: ['follow'], speed: 0.5, instructions: true, play: 'Next step' },
  dance: { label: 'Dance it', cameras: ['follow', 'firstPerson'], speed: 0.5, instructions: false, play: 'Dance' },
};
const STAGE_ORDER: readonly Stage[] = ['watch', 'step', 'dance'];
const ROLES: Record<Role, string> = { leader: 'Leader', follower: 'Follower' };

function button(text: string, onClick: () => void, className = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

/** A row of buttons with one pressed. Hidden when there is nothing to choose. */
function choices<T>(root: HTMLElement, onPick: (value: T) => void) {
  let labels = '';
  return (options: readonly { value: T; label: string }[], current: T) => {
    const next = options.map((o) => o.label).join('|');
    // Keep the buttons, and the focus on them, while the options stay the same.
    if (next !== labels) root.replaceChildren(...options.map(({ value, label }) => button(label, () => onPick(value))));
    labels = next;
    root.hidden = options.length < 2;
    options.forEach(({ value }, i) => root.children[i]!.setAttribute('aria-pressed', String(value === current)));
  };
}

const TEMPLATE = `
  <header>
    <h2 id="learnHeading" tabindex="-1">Learn the waltz</h2>
    <button type="button" id="learnExit">Exit</button>
  </header>
  <div class="choices" id="learnRoles" role="group" aria-label="The part you dance"></div>
  <ol id="learnLessons" aria-label="Lessons"></ol>
  <div id="learnLesson">
    <h3 id="learnTitle"></h3>
    <p id="learnGoal"></p>
    <p id="learnWords" class="hint"></p>
  </div>
  <div class="choices" id="learnParts" role="group" aria-label="Part of the lesson"></div>
  <div class="choices" id="learnStages" role="group" aria-label="Stage"></div>
  <div class="choices" id="learnCameras" role="group" aria-label="View"></div>
  <div id="learnCard">
    <span id="learnCount" aria-hidden="true"></span>
    <div>
      <p id="learnWhen"></p>
      <div id="learnStep" aria-live="polite"></div>
    </div>
  </div>
  <p id="learnTip"></p>
  <p id="learnHint" class="hint"></p>
  <p id="learnDone" role="status"></p>
  <div id="learnActions"></div>`;

export function createLearn(root: HTMLElement, host: LearnHost): Learn {
  const progress = loadProgress();
  const finished = new Set(progress.finished);
  let role = progress.role;
  let lesson: Lesson = LESSONS.find((l) => !finished.has(l.id)) ?? LESSONS[0]!;
  let part = 0;
  let stage: Stage = 'watch';
  let camera: LearnCamera = STAGES.watch.cameras[0];
  let timeline: Timeline | undefined;
  let beat = 0;
  let playing = false;
  let shown = '';

  root.innerHTML = TEMPLATE;
  const $ = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
  $('learnExit').addEventListener('click', host.exit);

  const save = () => saveProgress({ role, finished: [...finished] });

  const showRoles = choices<Role>($('learnRoles'), (value) => {
    role = value;
    save();
    render();
    showView();
  });
  const showParts = choices<number>($('learnParts'), (value) => start(lesson, value, 'watch'));
  const showStages = choices<Stage>($('learnStages'), (value) => start(lesson, part, value));
  const showCameras = choices<LearnCamera>($('learnCameras'), (value) => {
    camera = value;
    render();
    showView();
  });

  const lessonButtons = LESSONS.map((l, i) => {
    const b = button('', () => start(l, 0, 'watch'));
    b.innerHTML = `<span class="number">${i + 1}</span><span class="name">${l.title}</span>`;
    const item = document.createElement('li');
    item.append(b);
    $('learnLessons').append(item);
    return { l, b };
  });

  const action = button('', act, 'primary');
  const onward = button('', goOn);
  const forward = button('Face forward', host.faceForward);
  $('learnActions').append(action, onward, forward);

  function start(nextLesson: Lesson, nextPart: number, nextStage: Stage): void {
    lesson = nextLesson;
    part = nextPart;
    stage = nextStage;
    camera = STAGES[stage].cameras[0];
    host.load(lessonRoutine(lesson, part), STAGES[stage].speed);
    render();
    showView();
  }

  function showView(): void {
    const { self, partner } = CAMERAS[camera];
    host.view({ role, camera, self, partner });
  }

  const atEnd = () => !!timeline && beat >= timeline.beats;

  function act(): void {
    if (!timeline) return;
    if (stage !== 'step') return playing ? host.pause() : host.play();
    const from = atEnd() ? 0 : beat;
    host.play(timeline.events[eventAt(timeline, from)]!.t1);
  }

  /** What follows this stage, once its routine has reached the end. */
  function following(): { label: string; go: () => void } | undefined {
    const nextStage = STAGE_ORDER[STAGE_ORDER.indexOf(stage) + 1];
    if (nextStage) return { label: STAGES[nextStage].label, go: () => start(lesson, part, nextStage) };
    if (part + 1 < lesson.sequences.length) return { label: 'Next part', go: () => start(lesson, part + 1, 'watch') };
    const nextLesson = LESSONS[LESSONS.indexOf(lesson) + 1];
    return nextLesson && { label: 'Next lesson', go: () => start(nextLesson, 0, 'watch') };
  }

  function goOn(): void {
    following()?.go();
    action.focus();
  }

  function render(): void {
    const spec = STAGES[stage];
    showRoles((['leader', 'follower'] as const).map((value) => ({ value, label: ROLES[value] })), role);
    showParts(lesson.sequences.map((ids, value) => ({ value, label: ids.map(figureName).join(', ') })), part);
    showStages(STAGE_ORDER.map((value) => ({ value, label: STAGES[value].label })), stage);
    showCameras(spec.cameras.map((value) => ({ value, label: CAMERAS[value].label })), camera);
    for (const [i, { l, b }] of lessonButtons.entries()) {
      const done = finished.has(l.id);
      b.setAttribute('aria-pressed', String(l === lesson));
      b.setAttribute('aria-label', `Lesson ${i + 1}: ${l.title}${done ? ', finished' : ''}`);
      b.classList.toggle('finished', done);
    }
    $('learnTitle').textContent = lesson.title;
    $('learnGoal').textContent = lesson.goal;
    $('learnWords').textContent = lesson.words ?? '';
    // The goal is for watching. Later stages leave the room to the step and the tip.
    $('learnGoal').hidden = stage !== 'watch';
    $('learnWords').hidden = stage !== 'watch' || !lesson.words;

    $('learnCard').hidden = !spec.instructions;
    $('learnTip').textContent = `${ROLES[role]}: ${lesson.tips[role]}`;
    $('learnHint').textContent = CAMERAS[camera].hint;
    forward.hidden = camera !== 'firstPerson';
    shown = '';
  }

  function renderPlayback(): void {
    if (!timeline) return;
    const spec = STAGES[stage];
    const cue = cueAt(timeline, beat);
    const underway = !!cue && (playing || beat > cue.event.t0);
    const key = [cue?.index, playing, underway].join();
    if (key === shown) return;
    const sameStep = shown !== '' && shown.split(',')[0] === String(cue?.index ?? '');
    shown = key;

    action.textContent = !cue ? 'Again' : playing && !spec.instructions ? 'Pause' : spec.play;
    const next = cue ? undefined : following();
    onward.hidden = !next;
    onward.textContent = next ? `${next.label} →` : '';
    $('learnDone').textContent = cue || stage !== 'dance' ? '' : finished.has(lesson.id) && !next ? 'You have reached the end of the lessons. Well done!' : 'Well done! Dance it again, or move on.';
    if (!spec.instructions) return;

    $('learnCount').textContent = cue?.event.step.count ?? '✓';
    $('learnWhen').textContent = cue
      ? `${underway ? 'Now' : 'Next'} · ${figureName(cue.event.figureId)} · step ${cue.event.stepIndex + 1} of ${getFigure(cue.event.figureId).steps.length}`
      : 'Finished';
    // Replacing the same words would make a screen reader say them twice.
    if (sameStep) return;
    const { action: words, turn, footwork } = cue ? plainStep(cue.event.step, role) : { action: 'That is every step. Try it again, or dance it.' };
    $('learnStep').replaceChildren(...[words, turn, footwork].filter((t) => t !== undefined).map((text, i) => {
      const p = document.createElement('p');
      p.textContent = text;
      p.className = i ? 'detail' : 'action';
      return p;
    }));
  }

  return {
    open() {
      start(lesson, part, 'watch');
      $('learnHeading').focus();
    },
    update(nextTimeline, nextBeat, nextPlaying) {
      timeline = nextTimeline;
      beat = nextBeat;
      playing = nextPlaying;
      renderPlayback();
    },
    ended() {
      if (stage !== 'dance' || part !== lesson.sequences.length - 1) return;
      finished.add(lesson.id);
      save();
      render();
    },
  };
}
