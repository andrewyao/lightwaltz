/**
 * The set routine the viewer opens with: a preparation step and one lap of
 * the room, wall by wall.
 */
import { getFigure } from '../data/figures';
import { EIGHTH, type Body } from '../motion/geometry';
import { routineState, type Routine } from './routine';
import { normEighths, type Eighths, type FigureId } from './types';

export interface SetFigure {
  id: FigureId;
  /** Man's alignment at the end of the figure, against the LOD of the wall it ends on. */
  finish: Eighths;
  /**
   * Degrees the travel bends to the left of the chart, to follow the wall. A
   * turning figure only bends the way it turns: against it, the legs overreach.
   */
  veer: number;
  /** Degrees he faces to the left of `finish`, at most 15, also to follow the wall. */
  off: number;
  /** The figure takes the couple onto the next wall. */
  corner?: true;
}

const DW = -1;
const LOD = 0;
const DC = 1;
const BACK_DW = 3;
const BACK_LOD = 4;
const BACK_DC = -3;

/** In the corner where the first wall begins, which the lap comes back to. */
const START: Body = { pos: { x: -7.4, y: -2.5 }, heading: DW * EIGHTH };

export const LAP: readonly (readonly SetFigure[])[] = [
  [
    { id: 'preparationStep', finish: DW, veer: 0, off: 0 },
    { id: 'naturalSpinTurn', finish: BACK_DC, veer: 0, off: 15 },
    { id: 'reverseTurn46', finish: DW, veer: 25, off: 15 },
    { id: 'whisk', finish: DW, veer: 25, off: 15 },
    { id: 'chassePP', finish: DW, veer: 14, off: 7 },
    { id: 'naturalTurn13', finish: BACK_LOD, veer: 0, off: 4 },
    // Closing without weight keeps the LF free for the change, which then frees the RF for the corner.
    { id: 'hesitationChange', finish: DC, veer: 1, off: 4 },
    { id: 'closedChangeLF', finish: LOD, veer: 16, off: 9 },
  ],
  [
    { id: 'underturnedSpinTurn', finish: BACK_DC, veer: 0, off: 11, corner: true },
    { id: 'reverseTurn46', finish: DW, veer: 14, off: 12 },
    { id: 'whisk', finish: DW, veer: 25, off: 12 },
    { id: 'chassePP', finish: DW, veer: 8, off: 10 },
  ],
  [
    { id: 'underturnedSpinTurn', finish: BACK_DC, veer: 0, off: 13, corner: true },
    { id: 'reverseTurn46', finish: DW, veer: 14, off: 14 },
    // The reverse turn leaves the LF free, so a change links it to the natural turn.
    { id: 'closedChangeLF', finish: DW, veer: 25, off: 14 },
    { id: 'naturalTurn13', finish: BACK_DC, veer: 0, off: -3 },
    { id: 'outsideChangePP', finish: DW, veer: -25, off: -12 },
    { id: 'chassePP', finish: DW, veer: -13, off: -4 },
    { id: 'naturalTurn13', finish: BACK_LOD, veer: 0, off: -2 },
    { id: 'backWhisk', finish: DW, veer: -24, off: -3 },
    { id: 'chassePP', finish: DW, veer: -17, off: -1 },
  ],
  [
    // Both bars turn 1/8 less than usual, which adds up to the corner.
    { id: 'naturalTurn13', finish: BACK_DW, veer: 0, off: -1, corner: true },
    { id: 'hesitationChange', finish: DC, veer: -7, off: -1 },
    { id: 'reverseTurn', finish: DW, veer: 7, off: 9 },
    { id: 'closedChangeLF', finish: DW, veer: 25, off: 13 },
  ],
];

/** Appends a set figure, under- or overturned to finish at its alignment. */
function append(routine: Routine, { id, finish, veer, off, corner = false }: Omit<SetFigure, 'corner'> & { corner?: boolean }): Routine {
  const { body, wall } = routineState(routine);
  const lod = 2 * (wall + (corner ? 1 : 0));
  const usual = body.heading / EIGHTH - lod + getFigure(id).turn;
  return { ...routine, entries: [...routine.entries, { figureId: id, adjust: normEighths(finish + off / 45 - usual), veer: (veer * Math.PI) / 180, corner }] };
}

export function lapRoutine(): Routine {
  return LAP.flat().reduce<Routine>(append, { start: START, entries: [] });
}
