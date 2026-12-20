import { appendFigure, DEFAULT_ROOM, defaultStart, type Room, type Routine } from '../model/routine';
import type { Eighths, FigureId, Role, Step } from '../model/types';
import { eventAt, type StepEvent, type Timeline } from '../motion/choreography';
import { EIGHTH } from '../motion/geometry';
import { getFigure } from './figures';

export type LessonId = 'firstChange' | 'otherChange' | 'naturalTurn' | 'reverseTurn' | 'whiskChasse' | 'together';

export interface Lesson {
  id: LessonId;
  title: string;
  goal: string;
  /** New words the lesson needs. */
  words?: string;
  tips: Record<Role, string>;
  /** Where the leader stands: facing relative to the line of dance, and metres from the wall. */
  start: { alignment: Eighths; fromWall: number };
  /** Parts practised one after the other. The last part completes the lesson. */
  sequences: FigureId[][];
}

const DIAGONAL_TO_WALL: Eighths = -1;
const DIAGONAL_TO_CENTRE: Eighths = 1;

export const LESSONS: readonly Lesson[] = [
  {
    id: 'firstChange',
    title: 'Count 1-2-3 and your first change',
    goal: 'Three steps, one on each count. Travel on 1, step to the side on 2, bring your feet together on 3.',
    words: 'Everyone moves counter-clockwise around the room. That path is the line of dance. When you face along it, the wall is on your right and the centre of the room is on your left.',
    tips: {
      leader: 'Your left foot goes first, forward. On 3, stand on your left foot so your right foot is free.',
      follower: 'Your right foot goes first, back. On 3, stand on your right foot so your left foot is free.',
    },
    start: { alignment: DIAGONAL_TO_WALL, fromWall: 3 },
    sequences: [['closedChangeLF']],
  },
  {
    id: 'otherChange',
    title: 'The change on the other foot',
    goal: 'The same three steps, starting with the other foot. You start on a different diagonal, toward the centre of the room.',
    tips: {
      leader: 'Your right foot goes first this time, forward. Then left foot to the side, and close.',
      follower: 'Your left foot goes first this time, back. Then right foot to the side, and close.',
    },
    start: { alignment: DIAGONAL_TO_CENTRE, fromWall: 2 },
    sequences: [['closedChangeRF']],
  },
  {
    id: 'naturalTurn',
    title: 'Natural (right) turn',
    goal: 'A natural turn goes to the right. Learn the first three steps, then dance all six.',
    tips: {
      leader: 'You go forward on the first 1 and back on the second 1. The turn happens on 2 and 3, so step straight on 1.',
      follower: 'You go back on the first 1 and forward on the second 1. The turn happens on 2 and 3, so step straight on 1.',
    },
    start: { alignment: DIAGONAL_TO_WALL, fromWall: 2 },
    sequences: [['naturalTurn13'], ['naturalTurn']],
  },
  {
    id: 'reverseTurn',
    title: 'Reverse (left) turn',
    goal: 'A reverse turn goes to the left. It has the same 1-2-3, 1-2-3 as the natural turn, on the opposite feet.',
    tips: {
      leader: 'Start with your left foot, forward. The second 1 goes back on your right foot.',
      follower: 'Start with your right foot, back. The second 1 goes forward on your left foot.',
    },
    start: { alignment: DIAGONAL_TO_CENTRE, fromWall: 2 },
    sequences: [['reverseTurn']],
  },
  {
    id: 'whiskChasse',
    title: 'Whisk and chassé',
    goal: 'The whisk opens the two of you into a V shape called promenade. The chassé then travels along the room with one quick extra step.',
    tips: {
      leader: 'In the whisk, your left foot crosses behind your right on 3. Count the chassé "1, 2 and 3" and step on every word.',
      follower: 'In the whisk, your right foot crosses behind your left on 3. Count the chassé "1, 2 and 3", and turn back to your partner on 2.',
    },
    start: { alignment: DIAGONAL_TO_WALL, fromWall: 3 },
    sequences: [['whisk', 'chassePP']],
  },
  {
    id: 'together',
    title: 'Put it together',
    goal: 'Dance everything you have learned, one figure after another, with no stops.',
    tips: {
      leader: 'Each figure starts with the foot that is free. After every 3, feel which foot has no weight on it. That foot goes next.',
      follower: 'Each figure starts with the foot that is free. After every 3, feel which foot has no weight on it. That foot goes next.',
    },
    start: { alignment: DIAGONAL_TO_WALL, fromWall: 4 },
    sequences: [['closedChangeLF', 'naturalTurn', 'closedChangeRF', 'reverseTurn', 'whisk', 'chassePP']],
  },
];

export function lessonRoutine(lesson: Lesson, part: number, room: Room = DEFAULT_ROOM): Routine {
  const start = {
    pos: { x: defaultStart(room).pos.x, y: -room.depth / 2 + lesson.start.fromWall },
    heading: lesson.start.alignment * EIGHTH,
  };
  return lesson.sequences[part]!.reduce<Routine>(
    (routine, id) => appendFigure(routine, id, ['newcomer'], room, 'lenient'),
    { start, entries: [] },
  );
}

/** A figure's name without the chart's foot, as in "Closed Change (LF)". */
export const figureName = (id: FigureId): string => getFigure(id).name.replace(/ \([LR]F\)$/, '');

export interface PlainStep {
  action: string;
  /** Which way and how far the couple turns on this step. */
  turn?: string;
  /** How the foot meets the floor. The charts record this for the leader only. */
  footwork?: string;
}

const OPEN_SIDE: Record<Role, string> = { leader: 'left', follower: 'right' };

const FOOTWORK: Record<string, string> = {
  HT: 'Heel first, then toe.',
  TH: 'Toe first, then lower your heel.',
  T: 'Stay up on your toes.',
  'TH (pivot)': 'Toe first, then heel, as you turn.',
};

const TURNS: Record<number, string> = { 1: 'an eighth', 2: 'a quarter', 3: 'three eighths', 4: 'halfway around' };

/** A chart step in plain words for one dancer. */
export function plainStep(step: Step, role: Role): PlainStep {
  const side = OPEN_SIDE[role];
  const words = (role === 'leader' ? step.man : step.lady)
    .replace(/ in PP$/, step.dir === 'crossBehind'
      ? `, opening into promenade: a V shape, open to your ${side}`
      : `, in promenade: a V shape, open to your ${side}`)
    .replace(/\bLF\b/g, 'left foot')
    .replace(/\bRF\b/g, 'right foot')
    .replace(/\bfwd\b/g, 'forward')
    .replace(/\bdiag (forward|back)\b/, 'diagonally $1')
    .replace(/\bpivoting R\b/, 'pivoting to the right')
    .replace(/\bcloses to\b/, 'closes beside')
    .replace(/(foot|slightly) side\b/, '$1 to the side');
  const amount = TURNS[Math.abs(step.turn)];
  const footwork = role === 'leader' ? FOOTWORK[step.footwork] : undefined;
  return {
    action: words[0]!.toUpperCase() + words.slice(1),
    ...(amount ? { turn: `Turn ${amount} to the ${step.turn > 0 ? 'left' : 'right'}.` } : {}),
    ...(footwork ? { footwork } : {}),
  };
}

/** The step being danced at `beat`, or about to be when `beat` is on its first moment. Undefined at the end. */
export function cueAt(timeline: Timeline, beat: number): { index: number; event: StepEvent } | undefined {
  if (beat >= timeline.beats) return undefined;
  const index = eventAt(timeline, beat);
  return { index, event: timeline.events[index]! };
}
