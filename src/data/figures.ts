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

type Extras = Partial<Pick<Step, 'beats' | 'length' | 'position' | 'weight' | 'rise' | 'sway' | 'footwork'>>;
type RawStep = [Count, string, string, Direction, Eighths, Extras?];

interface RawFigure {
  id: FigureId;
  name: string;
  level: Level;
  start: { position?: Position; alignments: Eighths[] };
  steps: RawStep[];
  follows: FigureId[];
  note?: string;
}

const DEFAULT_RISE: Record<Count, [number, number]> = {
  '1': [0, 0.4],
  '2': [0.7, 1],
  '&': [1, 1],
  '3': [1, 0],
};

const NO_RISE: [number, number] = [0, 0];

// Travel of the couple in metres. Drive across the floor on a full
// first count, with a shorter swing on two and compact pivot/lock steps.
function defaultLength(dir: Direction, count: Count, beats: number, turn: Eighths): number {
  if (dir === 'close') return 0;
  if (dir === 'crossBehind' || dir === 'crossFront') return 0.15;
  if (beats < 1) return count === '1' ? 0.65 : 0.38;
  if (count === '1') return dir === 'fwd' || dir === 'back' ? 1.18 : 1.0;
  if (Math.abs(turn) >= 3) return 0.32;
  if (count === '3') return dir === 'back' ? 0.52 : 0.38;
  return dir === 'fwd' || dir === 'back' ? 0.65 : 0.52;
}

function defaultFootwork(count: Count, dir: Direction): string {
  if (count === '1') return dir === 'back' ? 'TH' : 'HT';
  if (count === '3') return 'TH';
  return 'T';
}

function buildFigure(raw: RawFigure): Figure {
  let position: Position = raw.start.position ?? 'closed';
  const steps: Step[] = raw.steps.map(([count, man, lady, dir, turn, x = {}]) => {
    const foot = man[0] as Foot;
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
      weight: x.weight ?? true,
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
    start: { freeFoot: first.foot, position: raw.start.position ?? 'closed', alignments: raw.start.alignments },
    end: { freeFoot, position: last.position },
    turn: steps.reduce((sum, s) => sum + s.turn, 0),
    follows: raw.follows,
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

// Figures that start forward on the LF facing DC: reverse-turning figures.
const REVERSE_ENTRIES: FigureId[] = [
  'reverseTurn',
  'reverseTurn13',
  'doubleReverseSpin',
  'closedTelemark',
  'openTelemarkCrossHesitation',
  'openTelemarkWing',
  'progressiveChasseR',
  'dragHesitation',
];
// Figures that start forward on the RF facing DW: natural-turning figures.
const NATURAL_ENTRIES: FigureId[] = ['naturalTurn', 'naturalTurn13', 'naturalSpinTurn'];
// Figures that start backward on the LF.
const BACKWARD_LF_ENTRIES: FigureId[] = [
  'closedImpetus',
  'hesitationChange',
  'outsideChange',
  'backWhisk',
  'backLock',
  'openImpetusCrossHesitation',
  'openImpetusWing',
  'outsideSpin',
];

const S = (sway: 'L' | 'R'): Extras => ({ sway });

const RAW: RawFigure[] = [
  // ---------------------------------------------------------------- Newcomer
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
    follows: BACKWARD_LF_ENTRIES,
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
      ['1', 'LF back, pivoting R', 'RF fwd, pivoting R', 'back', -4, { length: 0.3, footwork: 'TH (pivot)', rise: [0, 0.2] }],
      ['2', 'RF fwd, continuing to turn', 'LF back and slightly side', 'fwd', -2, { length: 0.45 }],
      ['3', 'LF side and slightly back', 'RF diag fwd', 'sideBack', -1, { length: 0.35 }],
    ],
    follows: ['reverseTurn46', 'reverseCorte', 'turningLock'],
  },
  {
    id: 'whisk',
    name: 'Whisk',
    level: 'newcomer',
    start: { alignments: [DW, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF diag fwd', 'LF diag back', 'diagFwd', 0, S('L')],
      ['3', 'LF crosses behind RF in PP', 'RF crosses behind LF in PP', 'crossBehind', 0, { position: 'promenade', sway: 'L', rise: [1, 0.3] }],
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
      ['1', 'LF back, commencing to turn R', 'RF fwd', 'back', 0],
      ['2', 'RF closes to LF (heel turn)', 'LF side, turning R', 'close', -3, { footwork: 'HT (heel turn)', sway: 'R' }],
      ['3', 'LF side and slightly back', 'RF diag fwd', 'sideBack', 0, { sway: 'R' }],
    ],
    follows: ['closedChangeRF'],
    note: 'Review: the chart ends "backing DC"; with 3/8 R from backing LOD the body model ends facing DC.',
  },
  {
    id: 'hesitationChange',
    name: 'Hesitation Change',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, turning R', 'RF fwd, turning R', 'back', 0, { rise: [0, 0.3] }],
      ['2', 'RF side (heel pull)', 'LF side', 'side', -3, { footwork: 'HT (heel pull)', rise: [0.3, 0.2], sway: 'R' }],
      ['3', 'LF closes to RF without weight', 'RF closes to LF without weight', 'close', 0, { weight: false, rise: NO_RISE, sway: 'R' }],
    ],
    follows: REVERSE_ENTRIES,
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
    follows: NATURAL_ENTRIES,
  },
  {
    id: 'reverseCorte',
    name: 'Reverse Corté',
    level: 'bronze',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'RF back, turning L', 'LF fwd, turning L', 'back', 0, { rise: [0, 0.4] }],
      ['2', 'LF closes to RF without weight (heel turn)', 'RF side', 'close', 1, { weight: false, rise: [0.6, 1], sway: 'R' }],
      ['3', 'LF held beside RF', 'LF closes to RF', 'close', 0, { weight: false, rise: [1, 0], sway: 'R' }],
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
      ['3', 'LF crosses behind RF in PP', 'RF crosses behind LF in PP', 'crossBehind', 1, { position: 'promenade', sway: 'R', rise: [1, 0.3] }],
    ],
    follows: ['chassePP', 'weaveFromPP'],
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
    name: 'Double Reverse Spin',
    level: 'bronze',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF closes to RF (heel turn)', 'side', 3, { beats: 0.5, sway: 'L' }],
      ['&', 'LF closing towards RF without weight, spinning on RF', 'RF side', 'close', 2, { weight: false, footwork: 'T (spin)', sway: 'L' }],
      ['3', 'LF closes to RF without weight (toe spin)', 'LF crosses in front of RF', 'close', 1, { weight: false, footwork: 'T', rise: [1, 0] }],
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
      ['2', 'RF back', 'LF fwd', 'back', 0, { beats: 0.5 }],
      ['&', 'LF crosses in front of RF', 'RF crosses behind LF', 'crossFront', 0],
      ['3', 'RF diag back', 'LF diag fwd', 'diagBack', 0, { position: 'closed' }],
    ],
    follows: ['outsideChange', 'closedImpetus', 'hesitationChange', 'openImpetusCrossHesitation', 'openImpetusWing', 'outsideSpin'],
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
    start: { position: 'promenade', alignments: [DC, LOD, DW] },
    steps: [
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF fwd, turning L', 'RF diag fwd, turning L', 'fwd', 1, { position: 'closed' }],
      ['3', 'RF side and slightly back', 'LF side and slightly fwd', 'sideBack', 2],
      ['1', 'LF back, partner outside', 'RF fwd, outside partner', 'back', 0, { position: 'outside' }],
      ['2', 'RF back', 'LF fwd', 'back', 1, { position: 'closed' }],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 2],
    ],
    follows: [...NATURAL_ENTRIES, 'reverseTurn46', 'reverseCorte', 'turningLock'],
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
    id: 'openTelemarkCrossHesitation',
    name: 'Open Telemark & Cross Hesitation',
    level: 'silver',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF closes to RF (heel turn)', 'side', 3, S('L')],
      ['3', 'LF side and slightly fwd in PP', 'RF diag fwd in PP', 'sideFwd', 3, { position: 'promenade', sway: 'L' }],
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF closes to RF without weight', 'RF fwd, turning L', 'close', 2, { weight: false, position: 'closed', rise: [0.6, 1] }],
      ['3', 'LF held beside RF', 'LF closes to RF', 'close', 0, { weight: false, rise: [1, 0] }],
    ],
    follows: REVERSE_ENTRIES,
  },
  {
    id: 'openTelemarkWing',
    name: 'Open Telemark and Wing',
    level: 'silver',
    start: { alignments: [DC, LOD] },
    steps: [
      ['1', 'LF fwd', 'RF back', 'fwd', 0],
      ['2', 'RF side', 'LF closes to RF (heel turn)', 'side', 3, S('L')],
      ['3', 'LF side and slightly fwd in PP', 'RF diag fwd in PP', 'sideFwd', 3, { position: 'promenade', sway: 'L' }],
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF closes towards RF without weight', 'RF fwd, around partner', 'close', 1, { weight: false, position: 'wing', sway: 'L' }],
      ['3', 'LF held beside RF, body turning L', 'LF fwd into wing position', 'close', 1, { weight: false, sway: 'L', rise: [1, 0] }],
    ],
    follows: REVERSE_ENTRIES,
  },
  {
    id: 'openImpetusCrossHesitation',
    name: 'Open Impetus and Cross Hesitation',
    level: 'silver',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, turning R', 'RF fwd, turning R', 'back', 0],
      ['2', 'RF closes to LF (heel turn)', 'LF side', 'close', -3, { footwork: 'HT (heel turn)', sway: 'R' }],
      ['3', 'LF diag fwd in PP', 'RF diag fwd in PP', 'diagFwd', 0, { position: 'promenade', sway: 'R' }],
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF closes to RF without weight', 'RF fwd, turning L', 'close', 0, { weight: false, position: 'closed', rise: [0.6, 1] }],
      ['3', 'LF held beside RF', 'LF closes to RF', 'close', 0, { weight: false, rise: [1, 0] }],
    ],
    follows: REVERSE_ENTRIES,
  },
  {
    id: 'openImpetusWing',
    name: 'Open Impetus and Wing',
    level: 'silver',
    start: { alignments: [BACK_LOD, BACK_DC] },
    steps: [
      ['1', 'LF back, turning R', 'RF fwd, turning R', 'back', 0],
      ['2', 'RF closes to LF (heel turn)', 'LF side', 'close', -3, { footwork: 'HT (heel turn)', sway: 'R' }],
      ['3', 'LF diag fwd in PP', 'RF diag fwd in PP', 'diagFwd', 0, { position: 'promenade', sway: 'R' }],
      ['1', 'RF fwd and across in PP', 'LF fwd and across in PP', 1, 0],
      ['2', 'LF closes towards RF without weight', 'RF fwd, around partner', 'close', 0, { weight: false, position: 'wing', sway: 'L' }],
      ['3', 'LF held beside RF, body turning L', 'LF fwd into wing position', 'close', 0, { weight: false, sway: 'L', rise: [1, 0] }],
    ],
    follows: REVERSE_ENTRIES,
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
      ['1', 'RF back', 'LF fwd', 'back', 0, { beats: 0.5 }],
      ['&', 'LF crosses in front of RF', 'RF crosses behind LF', 'crossFront', 0],
      ['2', 'RF back and slightly side, turning L', 'LF fwd, turning L', 'diagBack', 1, S('R')],
      ['3', 'LF side and slightly fwd', 'RF side and slightly back', 'sideFwd', 1],
    ],
    follows: NATURAL_ENTRIES,
  },
  {
    id: 'dragHesitation',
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
];

export const FIGURES: readonly Figure[] = RAW.map(buildFigure);

export const FIGURE_BY_ID: ReadonlyMap<FigureId, Figure> = new Map(FIGURES.map((f) => [f.id, f]));

export function getFigure(id: FigureId): Figure {
  const f = FIGURE_BY_ID.get(id);
  if (!f) throw new Error(`Unknown figure ${id}`);
  return f;
}
