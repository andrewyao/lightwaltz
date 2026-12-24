/**
 * The ISTD International Waltz syllabus, Newcomer to Silver.
 *
 * Each step is [count, man, lady, direction, turn, extras?]. The man's foot
 * comes from the first two letters of his action ("RF fwd" -> R); the lady
 * always uses the opposite foot. Turn is in eighths, left/reverse positive,
 * and is the man's body turn completed during that step.
 *
 * `follows` is drafted from standard ISTD amalgamations and is meant for
 * review: the graph validator checks every edge for foot, position and
 * alignment compatibility, so a wrong edge shows up in `npm test`.
 */
import type { Count, Direction, Eighths, Figure, FigureId, Foot, Level, Position, Step } from '../model/types';

type Extras = Partial<Pick<Step, 'beats' | 'length' | 'position' | 'weight' | 'rise' | 'sway' | 'footwork' | 'manHolds' | 'settles'>>;
type RawStep = [Count, string, string, Direction, Eighths, Extras?];

interface RawFigure {
  id: FigureId;
  name: string;
  level: Level;
  start: { position?: Position; alignments: Eighths[]; resolvesFrom?: Position[] };
  steps: RawStep[];
  follows: FigureId[];
  istdWithoutWeight?: true;
  note?: string;
}

const DEFAULT_RISE: Record<Count, [number, number]> = {
  '1': [0, 0.4],
  '2': [0.7, 1],
  '&': [1, 1],
  '3': [1, 0],
};

const NO_RISE: [number, number] = [0, 0];

// Travel of the couple in metres. Step as far as the legs swing without
// kneeling into it: across the floor on a full first
// count and swing nearly as far on two, with compact pivot/lock steps.
function defaultLength(dir: Direction, count: Count, beats: number, turn: Eighths): number {
  if (dir === 'close') return 0;
  if (dir === 'crossBehind' || dir === 'crossFront') return 0.15;
  if (beats < 1) return count === '1' ? 0.65 : count === '2' ? 0.5 : 0.38;
  if (count === '1') return dir === 'fwd' || dir === 'back' ? 0.96 : 0.86;
  if (Math.abs(turn) >= 3) return 0.32;
  if (count === '3') return dir === 'back' ? 0.52 : 0.38;
  return 0.86;
}

function defaultFootwork(count: Count, dir: Direction): string {
  if (count === '1') return dir === 'back' ? 'TH' : 'HT';
  if (count === '3') return 'TH';
  return 'T';
}

const footOf = (s: RawStep): Foot => s[1][0] as Foot;

/** A hold moves no foot; it is listed under the man's free foot, the next one to move. */
function heldFoot(raw: RawFigure, i: number): Foot {
  const next = raw.steps.slice(i + 1).find((s) => !s[5]?.manHolds);
  if (next) return footOf(next);
  const lastWeighted = raw.steps.slice(0, i).reverse().find((s) => !s[5]?.manHolds && s[5]?.weight !== false)!;
  return footOf(lastWeighted) === 'L' ? 'R' : 'L';
}

function buildFigure(raw: RawFigure): Figure {
  let position: Position = raw.start.position ?? 'closed';
  const steps: Step[] = raw.steps.map(([count, man, lady, dir, turn, x = {}], i) => {
    const foot = x.manHolds ? heldFoot(raw, i) : (man[0] as Foot);
    if (foot !== 'L' && foot !== 'R') throw new Error(`${raw.id}: man's action "${man}" must start with LF or RF`);
    position = x.position ?? position;
    const beats = x.beats ?? (count === '&' ? 0.5 : 1);
    return {
      count,
      beats,
      foot,
      dir,
      length: x.length ?? defaultLength(dir, count, beats, turn),
      turn,
      position,
      weight: !x.manHolds && (x.weight ?? true),
      settles: x.settles ?? false,
      manHolds: x.manHolds ?? false,
      rise: x.rise ?? DEFAULT_RISE[count],
      sway: x.sway ?? null,
      footwork: x.footwork ?? defaultFootwork(count, dir),
      man,
      lady,
    };
  });
  const first = steps[0]!;
  const last = steps[steps.length - 1]!;
  // After the last step the free foot is the one not carrying weight.
  const lastWeighted = [...steps].reverse().find((s) => s.weight)!;
  const freeFoot: Foot = lastWeighted.foot === 'L' ? 'R' : 'L';
  return {
    id: raw.id,
    name: raw.name,
    level: raw.level,
    steps,
    start: {
      freeFoot: first.foot,
      position: raw.start.position ?? 'closed',
      alignments: raw.start.alignments,
      ...(raw.start.resolvesFrom ? { resolvesFrom: raw.start.resolvesFrom } : {}),
    },
    end: { freeFoot, position: last.position },
    turn: steps.reduce((sum, s) => sum + s.turn, 0),
    follows: raw.follows,
    ...(raw.istdWithoutWeight ? { istdWithoutWeight: true } : {}),
    ...(raw.note ? { note: raw.note } : {}),
  };
}

// Alignment shorthands (man's facing relative to LOD).
const DW = -1;
const LOD = 0;
const DC = 1;
const BACK_DW = 3;
const BACK_LOD = 4;
const BACK_DC = 5;
const CENTRE = 2;

// Figures that start forward on the LF facing DC: reverse-turning figures.
const REVERSE_ENTRIES: FigureId[] = [
  'reverseTurn',
  'reverseTurn13',
  'doubleReverseSpin',
  'closedTelemark',
  'progressiveChasseR',
  'dragHesitation',
];
// Figures that start forward on the RF facing DW: natural-turning figures.
const NATURAL_ENTRIES: FigureId[] = ['naturalTurn', 'naturalTurn13', 'naturalSpinTurn', 'underturnedSpinTurn', 'runningSpinTurn'];
// Figures that start backward on the LF.
const BACKWARD_LF_ENTRIES: FigureId[] = [
  'closedImpetus',
  'hesitationChange',
  'outsideChange',
  'outsideChangePP',
  'backWhisk',
  'backLock',
  'outsideSpin',
];

const S = (sway: 'L' | 'R'): Extras => ({ sway });

const RAW: RawFigure[] = [
  // ---------------------------------------------------------------- Newcomer
  {
    id: 'preparationStep',
    name: 'Preparation Step',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'LF side', 'RF side', 'side', 0, { length: 0.5, footwork: 'T', rise: NO_RISE, settles: true }],
      ['2', 'RF takes the weight in place', 'LF takes the weight in place', 'side', 0, { length: 0.5, footwork: 'T', rise: NO_RISE, settles: true }],
      ['3', 'LF fwd', 'RF back', 'fwd', 0, { length: 0.92, footwork: 'HT', rise: NO_RISE }],
    ],
    follows: NATURAL_ENTRIES,
    note: 'Danced once, before the first bar. The weight goes onto the LF to the side, back over the RF where it stands, then forward with the LF following to receive it.',
  },
  {
    id: 'closedChangeRF',
    name: 'Closed Change (RF)',
    level: 'newcomer',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 0, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', 0, S('R')],
    ],
    follows: REVERSE_ENTRIES,
    note: 'Natural-to-reverse change. One of the "Closed Changes".',
  },
  {
    id: 'closedChangeLF',
    name: 'Closed Change (LF)',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side and slightly fwd', 'LF side and slightly back', 'sideFwd', 0, S('L')],
      ['3', 'LF closes to RF', 'RF closes to LF', 'close', 0, S('L')],
    ],
    follows: NATURAL_ENTRIES,
    note: 'Reverse-to-natural change. One of the "Closed Changes".',
  },
  {
    id: 'naturalTurn',
    name: 'Natural Turn',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
      ['1', 'LF back', 'RF fwd', 'back', 0],
      ['2', 'RF side', 'LF side', 'side', -2, S('L')],
      ['3', 'LF closes to RF', 'RF closes to LF', 'close', -1, S('L')],
    ],
    follows: ['closedChangeRF'],
  },
  {
    id: 'naturalTurn13',
    name: 'Natural Turn (1–3)',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
    ],
    follows: [...BACKWARD_LF_ENTRIES, 'tippleChasse'],
    note: 'First half of the Natural Turn, used to enter the backward figures.',
  },
  {
    id: 'reverseTurn',
    name: 'Reverse Turn',
    level: 'newcomer',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF side', 'side', 2, S('L')],
      ['3', 'LF closes to RF', 'RF closes to LF', 'close', 1, S('L')],
      ['1', 'RF back', 'LF fwd', 'back', 0],
      ['2', 'LF side', 'RF side', 'side', 2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', 1, S('R')],
    ],
    follows: ['closedChangeLF', 'whisk'],
  },
  {
    id: 'reverseTurn13',
    name: 'Reverse Turn (1–3)',
    level: 'newcomer',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF side', 'side', 2, S('L')],
      ['3', 'LF closes to RF', 'RF closes to LF', 'close', 1, S('L')],
    ],
    follows: ['reverseTurn46', 'reverseCorte', 'basicWeave', 'reversePivot'],
  },
  {
    id: 'reverseTurn46',
    name: 'Reverse Turn (4–6)',
    level: 'newcomer',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'RF back', 'LF fwd', 'back', 0],
      ['2', 'LF side', 'RF side', 'side', 2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', 1, S('R')],
    ],
    follows: ['closedChangeLF', 'whisk'],
  },
  {
    id: 'naturalSpinTurn',
    name: 'Natural Spin Turn',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
      ['1', 'LF back, pivoting R', 'RF fwd, pivoting R', 'back', -4, { length: 0.7, footwork: 'TH (pivot)', rise: [0, 0.2] }],
      ['2', 'RF fwd, continuing to turn', 'LF back and slightly side', 'fwd', -2, { length: 0.7 }],
      ['3', 'LF side and slightly back', 'RF diag fwd', 'sideBack', -1, { length: 0.6 }],
    ],
    follows: ['reverseTurn46', 'reverseCorte', 'turningLock'],
  },
  {
    id: 'underturnedSpinTurn',
    name: 'Natural Spin Turn (underturned)',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
      ['1', 'LF back, pivoting R', 'RF fwd, pivoting R', 'back', -3, { length: 0.72, footwork: 'TH (pivot)', rise: [0, 0.2] }],
      ['2', 'RF fwd, continuing to turn', 'LF back and slightly side', 'fwd', -1, { length: 0.7 }],
      ['3', 'LF side and slightly back', 'RF diag fwd', 'sideBack', -1, { length: 0.6 }],
    ],
    follows: ['reverseTurn46', 'reverseCorte'],
    note: 'Danced at a corner: turns 1/4 less than the Natural Spin Turn, so it ends backing DC of the new LOD.',
  },
  {
    id: 'whisk',
    name: 'Whisk',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF diag fwd', 'LF diag back', 'diagFwd', 0, S('L')],
      ['3', 'LF crosses behind RF in PP', 'RF crosses behind LF in PP', 'crossBehind', 0, { position: 'promenade', sway: 'L', rise: [1, 0.3], length: 0 }],
    ],
    follows: ['chassePP', 'weaveFromPP'],
  },
  {
    id: 'chassePP',
    name: 'Chassé from Promenade Position',
    level: 'newcomer',
    start: { position: 'promenade', alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF side and slightly fwd', 'RF side, turning to face partner', 'sideFwd', 0, { beats: 0.5, position: 'closed', sway: 'L' }],
      ['&', 'RF closes to LF', 'LF closes to RF', 'close', 0, { sway: 'L' }],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 0],
    ],
    follows: NATURAL_ENTRIES,
  },

  // ------------------------------------------------------------------ Bronze
  {
    id: 'closedImpetus',
    name: 'Closed Impetus',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, commencing to turn R', 'RF fwd', 'back', -1],
      ['2', 'RF closes to LF (heel turn)', 'LF side, turning R', 'close', -4, { footwork: 'HT (heel turn)', sway: 'R' }],
      ['3', 'LF side and slightly back', 'RF diag fwd', 'sideBack', -2, { sway: 'R' }],
    ],
    follows: ['reverseTurn46', 'reverseCorte', 'turningLock'],
    note: 'Review: turns 7/8 R from backing LOD, so that it ends backing DC as charted and keeps travelling along the LOD.',
  },
  {
    id: 'hesitationChange',
    istdWithoutWeight: true,
    name: 'Hesitation Change',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, turning R', 'RF fwd, turning R', 'back', 0, { rise: [0, 0.3] }],
      ['2', 'RF side (heel pull)', 'LF side', 'side', -3, { footwork: 'HT (heel pull)', rise: [0.3, 0.2], sway: 'R' }],
      ['3', 'LF closes to RF without weight', 'RF closes to LF without weight', 'close', 0, { weight: false, rise: NO_RISE, sway: 'R' }],
    ],
    follows: [...REVERSE_ENTRIES, 'closedChangeLF'],
  },
  {
    id: 'outsideChange',
    name: 'Outside Change',
    level: 'bronze',
    start: { alignments: [BACK_DC, BACK_LOD] },
    steps: [
      ['1', 'LF back', 'RF fwd', 'back', 0],
      ['2', 'RF back', 'LF fwd', 'back', 1, S('L')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 1, S('L')],
    ],
    follows: [...NATURAL_ENTRIES, 'crossChasse'],
  },
  {
    id: 'outsideChangePP',
    name: 'Outside Change to PP',
    level: 'bronze',
    start: { alignments: [BACK_DC, BACK_LOD] },
    steps: [
      ['1', 'LF back', 'RF fwd', 'back', 0],
      ['2', 'RF back', 'LF fwd', 'back', 1, S('L')],
      ['3', 'LF side and slightly fwd in PP', 'RF side and slightly back in PP', 'sideFwd', 1, { position: 'promenade', sway: 'L' }],
    ],
    follows: ['chassePP', 'weaveFromPP', 'wing'],
    note: 'The Outside Change, with the lady turned to promenade on 3.',
  },
  {
    id: 'reverseCorte',
    istdWithoutWeight: true,
    name: 'Reverse Corté',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'RF back, turning L', 'LF fwd, turning L', 'back', 0, { rise: [0, 0.4] }],
      ['2', 'LF closes to RF without weight (heel turn)', 'RF side', 'close', 1, { weight: false, rise: [0.6, 1], sway: 'R' }],
      ['3', 'Hold, LF beside RF', 'LF closes to RF', 'close', 0, { manHolds: true, rise: [1, 0], sway: 'R' }],
    ],
    follows: ['backWhisk', 'hesitationChange', 'outsideChange', 'closedImpetus', 'backLock'],
    note: 'Review: the chart turn is 3/8 L with the body turning less; the body model uses 1/8.',
  },
  {
    id: 'backWhisk',
    name: 'Back Whisk',
    level: 'bronze',
    start: { alignments: [BACK_DW, BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back', 'RF fwd', 'back', 0],
      ['2', 'RF diag back', 'LF diag fwd', 'diagBack', 1, S('R')],
      ['3', 'LF crosses behind RF in PP', 'RF crosses behind LF in PP', 'crossBehind', 1, { position: 'promenade', sway: 'R', rise: [1, 0.3], length: 0 }],
    ],
    follows: ['chassePP', 'weaveFromPP', 'wing'],
  },
  {
    id: 'basicWeave',
    name: 'Basic Weave',
    level: 'bronze',
    start: { alignments: [BACK_LOD] },
    steps: [
      ['1', 'RF back', 'LF fwd', 'back', 0],
      ['2', 'LF back, turning L', 'RF fwd', 'back', 1],
      ['3', 'RF back', 'LF fwd', 'back', 0],
      ['1', 'LF side', 'RF side', 'side', 1],
      ['2', 'RF fwd, outside partner', 'LF back', 'fwd', 0, { position: 'outside' }],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 1, { position: 'closed' }],
    ],
    follows: NATURAL_ENTRIES,
  },
  {
    id: 'doubleReverseSpin',
    istdWithoutWeight: true,
    name: 'Double Reverse Spin',
    level: 'bronze',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF closes to RF (heel turn)', 'side', 3, { beats: 0.5, sway: 'L' }],
      ['&', 'LF closing towards RF without weight, spinning on RF', 'RF side', 'close', 2, { weight: false, footwork: 'T (spin)', sway: 'L' }],
      ['3', 'Hold, completing the spin on RF', 'LF crosses in front of RF', 'close', 1, { manHolds: true, footwork: 'T', rise: [1, 0] }],
    ],
    follows: ['closedChangeLF', 'whisk'],
  },
  {
    id: 'reversePivot',
    name: 'Reverse Pivot',
    level: 'bronze',
    start: { alignments: [BACK_LOD] },
    steps: [
      ['&', 'RF back, pivoting L', 'LF fwd, pivoting L', 'back', 3, { length: 0.2, footwork: 'TH (pivot)', rise: NO_RISE }],
    ],
    follows: ['doubleReverseSpin', 'closedChangeLF', 'whisk'],
    note: 'Danced on the "&" of the previous bar.',
  },
  {
    id: 'backLock',
    name: 'Back Lock',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back', 'RF fwd, outside partner', 'back', 0, { position: 'outside' }],
      ['2', 'RF back', 'LF fwd', 'back', 0, { beats: 0.5, length: 0.77 }],
      ['&', 'LF crosses in front of RF', 'RF crosses behind LF', 'crossFront', 0],
      ['3', 'RF diag back', 'LF diag fwd', 'diagBack', 0, { position: 'closed', length: 0.79 }],
    ],
    follows: ['outsideChange', 'closedImpetus', 'hesitationChange', 'outsideSpin'],
    note: 'Review: drafted as the LF-starting back lock, to fit after Natural Turn 1–3 and Drag Hesitation.',
  },
  {
    id: 'progressiveChasseR',
    name: 'Progressive Chassé to R',
    level: 'bronze',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF side', 'side', 1, { beats: 0.5, sway: 'L' }],
      ['&', 'LF closes to RF', 'RF closes to LF', 'close', 0, S('L')],
      ['3', 'RF side and slightly back', 'LF side and slightly fwd', 'sideBack', 1],
    ],
    follows: ['backWhisk', 'backLock', 'outsideChange', 'hesitationChange', 'closedImpetus'],
  },

  // ------------------------------------------------------------------ Silver
  {
    id: 'weaveFromPP',
    name: 'Weave from Promenade Position',
    level: 'silver',
    start: { position: 'promenade', alignments: [DC, LOD] },
    steps: [
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF fwd, turning L', 'RF diag fwd, turning L', 'fwd', 1, { position: 'closed' }],
      ['3', 'RF side and slightly back', 'LF side and slightly fwd', 'sideBack', 2],
      ['1', 'LF back, partner outside', 'RF fwd, outside partner', 'back', 0, { position: 'outside' }],
      ['2', 'RF back', 'LF fwd', 'back', 1, { position: 'closed' }],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 2],
    ],
    follows: NATURAL_ENTRIES,
  },
  {
    id: 'closedTelemark',
    name: 'Closed Telemark',
    level: 'silver',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF closes to RF (heel turn)', 'side', 3, S('L')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 3, S('L')],
    ],
    follows: NATURAL_ENTRIES,
  },
  {
    id: 'outsideSpin',
    name: 'Outside Spin',
    level: 'silver',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, small step, toe turn R', 'RF fwd, outside partner', 'back', -3, { length: 0.15, footwork: 'T (toe pivot)', position: 'outside' }],
      ['2', 'RF fwd, continuing to turn', 'LF closes to RF', 'fwd', -3, { length: 0.1, position: 'closed', sway: 'R' }],
      ['3', 'LF side and slightly back', 'RF side and slightly fwd', 'sideBack', -1, { length: 0.25, sway: 'R' }],
    ],
    follows: ['reverseTurn46', 'reverseCorte', 'turningLock'],
  },
  {
    id: 'turningLock',
    name: 'Turning Lock',
    level: 'silver',
    start: { alignments: [BACK_DC, BACK_LOD] },
    steps: [
      ['1', 'RF back', 'LF fwd', 'back', 0, { beats: 0.5, length: 0.75 }],
      ['&', 'LF crosses in front of RF', 'RF crosses behind LF', 'crossFront', 0],
      ['2', 'RF back and slightly side, turning L', 'LF fwd, turning L', 'back', 1, S('R')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 1, { length: 0.79 }],
    ],
    follows: [...NATURAL_ENTRIES, 'chasseRF'],
  },
  {
    id: 'dragHesitation',
    istdWithoutWeight: true,
    name: 'Drag Hesitation',
    level: 'silver',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd, turning L', 'RF back, turning L', 'fwd', 0],
      ['2', 'RF side', 'LF side', 'side', 2, { sway: 'L' }],
      ['3', 'LF closes to RF without weight (drag)', 'RF closes to LF without weight', 'close', 1, { weight: false, sway: 'L', rise: [1, 0] }],
    ],
    follows: ['backLock', 'outsideChange', 'backWhisk', 'closedImpetus', 'hesitationChange'],
    note: 'Marked (*) in the source syllabus list.',
  },
  // -------------------------------------------------------------------- Gold
  {
    id: 'leftWhisk',
    name: 'Left Whisk',
    level: 'gold',
    start: { alignments: [CENTRE, DC] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', -1, S('R')],
      ['3', 'RF crosses well behind LF, body turning L', 'LF crosses well behind RF', 'crossBehind', 0, { sway: 'R', rise: [1, 0.4] }],
    ],
    follows: ['standingSpin'],
    note: 'Roundalab chart. The man ends with weight on the crossed RF, ready to unwind.',
  },

  // ---------------------------------------------------- Open (non-syllabus)
  {
    id: 'chasseRF',
    name: 'Chassé (RF)',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF diag fwd, turning L', 'RF diag back, turning L', 'diagFwd', 1, { beats: 0.5, sway: 'R' }],
      ['&', 'RF closes to LF', 'LF closes to RF', 'close', 0, S('R')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 1],
    ],
    follows: ['quickOpenReverse'],
    note: 'Review: drafted so that the RF-led Quick Open Reverse can follow the Turning Lock.',
  },
  {
    id: 'quickOpenReverse',
    name: 'Quick Open Reverse',
    level: 'open',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'RF fwd in CBMP', 'LF back in CBMP', 'fwd', 0],
      ['2', 'LF fwd, turning L', 'RF back, turning L', 'fwd', 1, { beats: 0.5 }],
      ['&', 'RF side and back', 'LF side and fwd', 'sideBack', 2, S('L')],
      ['3', 'LF back, partner outside', 'RF fwd, outside partner', 'back', 0, { position: 'outside', sway: 'L' }],
    ],
    follows: ['tumbleTurn'],
    note: 'Roundalab chart, timed 1, 2&, 3.',
  },
  {
    id: 'tumbleTurn',
    name: 'Tumble Turn',
    level: 'open',
    start: { alignments: [BACK_LOD, BACK_DC], resolvesFrom: ['promenade'] },
    steps: [
      ['1', 'RF back, turning L', 'LF fwd, turning L', 'back', 2, { beats: 0.5 }],
      ['&', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 0, S('R')],
      ['2', 'RF fwd outside partner, rising', 'LF back under body', 'fwd', 2, { position: 'outside', sway: 'R' }],
      ['3', 'LF fwd, lowering with a pivoting action to L', 'RF back, lowering, pivoting L', 'fwd', 2, { position: 'closed', sway: 'L', rise: [1, 0.2] }],
    ],
    follows: ['throwawayOversway', 'leftWhisk'],
    note: 'Roundalab chart, timed 1&, 2, 3. The chart turns 3/4 to 7/8; this draft turns 3/4.',
  },
  {
    id: 'throwawayOversway',
    name: 'Throwaway Oversway',
    level: 'open',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'RF back, turning L', 'LF fwd, turning L', 'back', 1],
      ['2', 'LF side and fwd, relaxing L knee, RF pointing back (oversway)', 'RF side and fwd, LF sliding back to point', 'sideFwd', 0, { beats: 2, rise: NO_RISE, sway: 'R', length: 0.81 }],
    ],
    follows: ['sideLock'],
    note: 'Review: Roundalab charts the oversway as one step; from closed position the man steps back first. That back step is included here.',
  },
  {
    id: 'sideLock',
    name: 'Side Lock',
    level: 'open',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back, turning L', 'fwd', 0],
      ['2', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', -1, { beats: 0.5, length: 0.77, sway: 'L' }],
      ['&', 'RF crosses behind LF', 'LF crosses in front of RF', 'crossBehind', 0, S('L')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', -1, { length: 0.79 }],
    ],
    follows: ['rightLunge'],
    note: 'Review: the Roundalab Slow Side Lock ends on the crossing step. This draft adds a chassé ending so the RF is free for the Right Lunge.',
  },
  {
    id: 'backSideLock',
    name: 'Side Lock (backing)',
    level: 'open',
    start: { alignments: [BACK_DC, BACK_LOD] },
    steps: [
      ['1', 'LF back, partner outside', 'RF fwd, outside partner', 'back', 0, { position: 'outside' }],
      ['2', 'RF side, turning R', 'LF side, turning R', 'side', -2, { beats: 0.5, length: 0.77, position: 'closed', sway: 'R' }],
      ['&', 'LF crosses in front of RF', 'RF crosses behind LF', 'crossFront', 0, S('R')],
      ['3', 'RF side and slightly fwd', 'LF side and slightly back', 'sideFwd', -2, { length: 0.79 }],
    ],
    follows: ['bounceFallaway'],
    note: 'Review: drafted for the side lock that follows the Running Spin Turn, which leaves the LF free.',
  },
  {
    id: 'rightLunge',
    name: 'Right Lunge',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF side and slightly fwd, flexing into the lunge', 'LF side and slightly back, flexing into the lunge', 'sideFwd', 0, { beats: 2, rise: NO_RISE, sway: 'L', length: 0.83 }],
      ['3', 'LF side, recovering', 'RF side, recovering', 'side', 0, { rise: NO_RISE, length: 0.8 }],
    ],
    follows: ['checkedNaturalSlip'],
    note: 'Roundalab charts the lunge; its exit varies. This draft recovers onto the LF.',
  },
  {
    id: 'checkedNaturalSlip',
    name: 'Natural Check and Slip Pivot',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF fwd on toe, turning R, checking', 'RF closes to LF, turning R, checking', 'fwd', -1, { sway: 'L', length: 0.4 }],
      ['3', 'RF back, slipping and turning L', 'LF fwd, slipping, turning L', 'back', 3, { length: 0.3 }],
    ],
    follows: ['progressiveChasseR'],
    note: 'Roundalab "Checked Natural Slip": closed throughout, ends facing DC.',
  },
  {
    id: 'tippleChasse',
    name: 'Tipple Chassé to R',
    level: 'open',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, turning R', 'RF fwd, turning R', 'back', -1],
      ['2', 'RF side', 'LF side', 'side', -2, { beats: 0.5, sway: 'L' }],
      ['&', 'LF closes to RF', 'RF closes to LF', 'close', 0, S('L')],
      ['3', 'RF side and slightly fwd', 'LF side and slightly back', 'sideFwd', -2, { beats: 0.5 }],
      ['&', 'LF fwd', 'RF back', 'fwd', 0],
    ],
    follows: ['runningSpinTurn', 'naturalTurn', 'naturalSpinTurn'],
    note: 'Review: Roundalab ends on the RF side step. The extra LF fwd on "3&" leaves the RF free for the Running Spin Turn.',
  },
  {
    id: 'runningSpinTurn',
    name: 'Running Spin Turn',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd', 'LF back', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
      ['1', 'LF back, pivoting R', 'RF fwd, pivoting R', 'back', -4, { length: 0.7, footwork: 'TH (pivot)', rise: [0, 0.2] }],
      ['2', 'RF fwd, continuing to turn', 'LF back, continuing to turn', 'fwd', -2, { beats: 0.5, length: 0.7 }],
      ['&', 'LF side', 'RF side', 'side', -1, { length: 0.6 }],
      ['3', 'RF back, partner outside', 'LF fwd, outside partner', 'back', 0, { position: 'outside', sway: 'L' }],
    ],
    follows: ['backSideLock', 'outsideChange', 'backLock'],
    note: 'Natural Turn 1–3, then the Roundalab Running Spin (1, 2&, 3).',
  },
  {
    id: 'bounceFallaway',
    name: 'Bounce Fallaway',
    level: 'open',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd, turning L', 'RF back, turning L', 'fwd', 0],
      ['2', 'RF side, bouncing', 'LF side, bouncing', 'side', 2, { sway: 'R' }],
      ['3', 'LF crosses behind RF in fallaway', 'RF crosses behind LF in fallaway', 'crossBehind', 1, { position: 'promenade', rise: [1, 0.2] }],
    ],
    follows: ['tumbleTurn'],
    note: 'Review: charted as the Roundalab Reverse Fallaway from closed position, with a bounce on 2.',
  },
  {
    id: 'standingSpin',
    name: 'Standing Spin',
    level: 'open',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd, small step, spinning L', 'RF fwd around partner', 'fwd', 2, { length: 0.15 }],
      ['2', 'RF closes to LF, continuing to spin', 'LF fwd around partner', 'close', 2],
      ['3', 'LF closes to RF, completing the spin', 'RF fwd around partner', 'close', 2, { rise: [1, 0] }],
    ],
    follows: ['sameFootLunge'],
    note: 'Review: the man turns on the spot, changing weight on every count, while the lady runs around him.',
  },
  {
    id: 'sameFootLunge',
    name: 'Same Foot Lunge',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['&', 'Hold', 'LF closes to RF', 'close', 0, { beats: 0.5, manHolds: true, rise: NO_RISE }],
      ['1', 'RF side and slightly fwd, lunging, looking R', 'RF back under body, lunging, looking L', 'sideFwd', 0, { beats: 2, rise: NO_RISE, sway: 'R', length: 0.88 }],
      ['&', 'Hold the lunge', 'LF closes to RF', 'close', 0, { beats: 0.5, manHolds: true, rise: NO_RISE }],
    ],
    follows: ['developeKick'],
    note: 'Review: both partners lunge on the RF. The man holds while the lady changes weight first and last, so the couple leaves on opposite feet.',
  },
  {
    id: 'developeKick',
    name: 'Developé and Kick',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'LF fwd outside partner, checking', 'RF back, LF develops and kicks', 'fwd', 0, { beats: 3, position: 'outside', rise: NO_RISE, length: 0.77 }],
    ],
    follows: ['closedWeave'],
    note: 'Roundalab Developé: the man holds a checked step while the lady draws the free foot up her leg and extends it.',
  },
  {
    id: 'closedWeave',
    name: 'Closed Weave',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd, turning R', 'LF back, turning R', 'fwd', 0],
      ['2', 'LF side', 'RF side', 'side', -2, S('R')],
      ['3', 'RF back', 'LF fwd', 'back', -1],
      ['1', 'LF back', 'RF fwd', 'back', 0],
      ['2', 'RF back, turning L', 'LF fwd, turning L', 'back', 1, { beats: 2 }],
    ],
    follows: ['outsideChange', 'backWhisk', 'closedImpetus', 'hesitationChange'],
    note: 'Review: the Roundalab Natural Weave danced in closed position, ending on the RF back so that the Outside Change can follow.',
  },
  {
    id: 'wing',
    name: 'Wing',
    level: 'open',
    start: { position: 'promenade', alignments: [DW, LOD, DC] },
    steps: [
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'Hold, body turning L', 'RF fwd, around partner', 'close', 1, { manHolds: true, position: 'wing', sway: 'L' }],
      ['3', 'Hold, body turning L', 'LF fwd into wing position', 'close', 1, { manHolds: true, sway: 'L', rise: [1, 0] }],
    ],
    follows: REVERSE_ENTRIES,
    note: 'From the second half of the ISTD Open Telemark and Wing. The man stays on his RF while the lady walks around him, so the LF is free for the next figure.',
  },
  {
    id: 'crossChasse',
    name: 'Cross Chassé (Fishtail)',
    level: 'open',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'RF fwd, checking', 'LF back', 'fwd', 0],
      ['2', 'LF crosses behind RF', 'RF crosses in front of LF', 'crossBehind', 0, { beats: 0.5 }],
      ['&', 'RF side and slightly fwd', 'LF side and slightly back', 'sideFwd', 0],
      ['3', 'LF fwd', 'RF back', 'fwd', 0],
    ],
    follows: NATURAL_ENTRIES,
    note: 'Review: drafted from the quickstep Fishtail (鱼尾) in waltz timing.',
  },
];

export const FIGURES: readonly Figure[] = RAW.map(buildFigure);

export const FIGURE_BY_ID: ReadonlyMap<FigureId, Figure> = new Map(FIGURES.map((f) => [f.id, f]));

export function getFigure(id: FigureId): Figure {
  const f = FIGURE_BY_ID.get(id);
  if (!f) throw new Error(`Unknown figure ${id}`);
  return f;
}
