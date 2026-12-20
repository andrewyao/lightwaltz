/**
 * Angles in the data are in eighths of a turn (1 = 45°), counter-clockwise
 * positive, so a reverse (left) turn is positive and a natural (right) turn is
 * negative. Alignment is the man's facing relative to the line of dance:
 * LOD = 0, DC = 1, centre = 2, wall = -2, DW = -1, backing LOD = 4.
 */
export type Eighths = number;

export type Foot = 'L' | 'R';
export type Level = 'newcomer' | 'bronze' | 'silver' | 'gold' | 'open';
export type Position = 'closed' | 'promenade' | 'outside' | 'wing';

/**
 * Where the stepping foot goes, relative to the dancer's body. `side`,
 * `diagFwd`, `diagBack`, `sideFwd` and `sideBack` resolve to the stepping
 * foot's side; a number is an explicit direction in eighths.
 */
export type Direction =
  | 'fwd'
  | 'back'
  | 'side'
  | 'sideFwd'
  | 'sideBack'
  | 'diagFwd'
  | 'diagBack'
  | 'close'
  | 'crossBehind'
  | 'crossFront'
  | Eighths;

export type Count = '1' | '2' | '3' | '&';

export interface Step {
  count: Count;
  beats: number;
  foot: Foot;
  dir: Direction;
  /** Body travel in metres. */
  length: number;
  /** Turn of the man's body completed during this step. */
  turn: Eighths;
  /** Position the couple is in at the end of the step. */
  position: Position;
  /** False when the foot moves without taking weight (drag, hesitation). */
  weight: boolean;
  /** The body comes to rest over this foot before it moves on, instead of travelling through. */
  settles: boolean;
  /** The man stays still on this step while the lady moves: no foot of his moves. */
  manHolds: boolean;
  /** Rise level [when the step lands, at the end of the step], 0 = down, 1 = up on toes. */
  rise: [number, number];
  sway: 'L' | 'R' | null;
  footwork: string;
  /** Man's action as it reads in a chart, e.g. "RF fwd". */
  man: string;
  /** Lady's action, e.g. "LF back". */
  lady: string;
}

export interface FigureState {
  /** The man's foot that is free to move. */
  freeFoot: Foot;
  position: Position;
}

export interface Figure {
  id: FigureId;
  name: string;
  level: Level;
  steps: Step[];
  start: FigureState & {
    /** Alignments this figure is normally started at. */
    alignments: Eighths[];
    /** Other positions the first step resolves from, such as a fallaway the first step closes. */
    resolvesFrom?: Position[];
  };
  end: FigureState;
  /** Total turn of the man's body over the figure. Derived from steps. */
  turn: Eighths;
  follows: FigureId[];
  /**
   * The ISTD chart has a step without weight here (a hesitation, drag or
   * heel turn closing without weight). Only these figures may skip a
   * change of weight.
   */
  istdWithoutWeight?: true;
  note?: string;
}

export type FigureId =
  | 'preparationStep'
  | 'closedChangeRF'
  | 'closedChangeLF'
  | 'naturalTurn'
  | 'naturalTurn13'
  | 'reverseTurn'
  | 'reverseTurn13'
  | 'reverseTurn46'
  | 'naturalSpinTurn'
  | 'underturnedSpinTurn'
  | 'whisk'
  | 'chassePP'
  | 'closedImpetus'
  | 'hesitationChange'
  | 'outsideChange'
  | 'outsideChangePP'
  | 'reverseCorte'
  | 'backWhisk'
  | 'basicWeave'
  | 'doubleReverseSpin'
  | 'reversePivot'
  | 'backLock'
  | 'progressiveChasseR'
  | 'weaveFromPP'
  | 'closedTelemark'
  | 'outsideSpin'
  | 'turningLock'
  | 'dragHesitation'
  | 'leftWhisk'
  | 'chasseRF'
  | 'quickOpenReverse'
  | 'tumbleTurn'
  | 'throwawayOversway'
  | 'sideLock'
  | 'backSideLock'
  | 'rightLunge'
  | 'checkedNaturalSlip'
  | 'tippleChasse'
  | 'runningSpinTurn'
  | 'bounceFallaway'
  | 'standingSpin'
  | 'sameFootLunge'
  | 'developeKick'
  | 'closedWeave'
  | 'wing'
  | 'crossChasse';

export const LEVELS: readonly Level[] = ['newcomer', 'bronze', 'silver', 'gold', 'open'];

/** Normalise an alignment into (-4, 4]. */
export function normEighths(a: Eighths): Eighths {
  let x = ((a % 8) + 8) % 8;
  if (x > 4) x -= 8;
  return x;
}

export const ALIGNMENT_NAMES: Record<string, string> = {
  '0': 'facing LOD',
  '1': 'facing DC',
  '2': 'facing centre',
  '3': 'backing DW',
  '4': 'backing LOD',
  '-3': 'backing DC',
  '-2': 'facing wall',
  '-1': 'facing DW',
};

export function alignmentName(a: Eighths): string {
  return ALIGNMENT_NAMES[String(normEighths(a))] ?? `${a}/8`;
}
