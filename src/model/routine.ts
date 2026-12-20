/**
 * Routines: walks over the figure graph that respect the room. The couple's
 * world facing is tracked; a figure may follow only if its start alignment,
 * measured against the LOD of the wall the couple is on (or of the next wall
 * when near a corner), is within tolerance.
 */
import { FIGURES, getFigure } from '../data/figures';
import { buildTimeline, manPath, type TimelineEntry, type Timeline } from '../motion/choreography';
import { EIGHTH, type Body, type Vec2 } from '../motion/geometry';
import { CORNER_SHIFT, matchAlignment, stateCompatible } from './graph';
import { LEVELS, normEighths, type Eighths, type Figure, type FigureId, type Level } from './types';

export interface Room {
  /** Length of the long sides, along x. */
  width: number;
  /** Length of the short sides, along y. */
  depth: number;
  /** Distance the couple keeps from the walls. */
  margin: number;
}

export const DEFAULT_ROOM: Room = { width: 20, depth: 13, margin: 0.8 };

export interface RoutineEntry extends TimelineEntry {
  /** True when this figure took the couple around a corner onto the next wall. */
  corner: boolean;
}

export interface Routine {
  start: Body;
  entries: RoutineEntry[];
}

/** Start near the first corner of the first long wall, facing diagonal wall. */
export function defaultStart(room: Room = DEFAULT_ROOM): Body {
  return { pos: { x: -room.width / 2 + 3, y: -room.depth / 2 + 2 }, heading: -EIGHTH };
}

/** Distance from wall `w` (0 = bottom, LOD +x; 1 = right, +y; 2 = top, -x; 3 = left, -y). */
export function wallDistance(p: Vec2, w: number, room: Room): number {
  switch (((w % 4) + 4) % 4) {
    case 0:
      return p.y + room.depth / 2;
    case 1:
      return room.width / 2 - p.x;
    case 2:
      return room.depth / 2 - p.y;
    default:
      return p.x + room.width / 2;
  }
}

/** LOD angle, in eighths, along wall `w`. */
const lodOf = (w: number): Eighths => 2 * w;

/** Distance left to travel along wall `w` before reaching the next wall. */
function distanceToCorner(p: Vec2, w: number, room: Room): number {
  return wallDistance(p, w + 1, room);
}

const CORNER_ZONE = 5;
const MUST_TURN = 2.5;

export const headingEighths = (body: Body): Eighths => Math.round(body.heading / EIGHTH);

/** Man's alignment relative to the LOD of wall `w`. */
export function alignmentOn(body: Body, w: number): Eighths {
  return normEighths(headingEighths(body) - lodOf(w));
}

export interface RoutineState {
  body: Body;
  last?: Figure;
  wall: number;
  alignment: Eighths;
}

/**
 * The wall the couple dances along during an entry. The couple starts on wall
 * 0. A corner figure starts at an alignment of the next wall, so it counts for
 * that wall from its first step.
 */
export function wallAt(routine: Routine, entryIndex: number): number {
  return routine.entries.slice(0, entryIndex + 1).filter((e) => e.corner).length % 4;
}

export function routineState(routine: Routine): RoutineState {
  let body = routine.start;
  let last: Figure | undefined;
  for (const e of routine.entries) {
    const figure = getFigure(e.figureId);
    const path = manPath(figure, body, e.adjust, last?.end.position);
    body = path[path.length - 1]!;
    last = figure;
  }
  const wall = wallAt(routine, routine.entries.length - 1);
  return {
    body,
    wall,
    alignment: alignmentOn(body, wall),
    ...(last ? { last } : {}),
  };
}

export interface Candidate {
  figure: Figure;
  adjust: Eighths;
  corner: boolean;
  /** How far, in metres, the figure would take the man past the room margin. */
  overshoot: number;
  /** Distance travelled along the LOD. */
  progress: number;
  /** Distance from the wall the couple dances along, at the end of the figure. */
  fromWall: number;
}

function overshoot(p: Vec2, room: Room): number {
  const ox = Math.max(0, Math.abs(p.x) - (room.width / 2 - room.margin));
  const oy = Math.max(0, Math.abs(p.y) - (room.depth / 2 - room.margin));
  return ox + oy;
}

/**
 * `strict` makes the couple turn every corner it reaches. `lenient` lets a
 * fixed routine run on past a corner when its next figure cannot turn it.
 */
export type CornerRule = 'strict' | 'lenient';

/**
 * Figures that may be danced next, with the alignment adjustment each needs.
 * An empty routine may start with any figure that starts at its alignment.
 */
export function candidates(routine: Routine, levels: readonly Level[], room: Room = DEFAULT_ROOM, cornerRule: CornerRule = 'strict'): Candidate[] {
  const state = routineState(routine);
  const pool = state.last ? state.last.follows.map(getFigure).filter((f) => stateCompatible(state.last!, f)) : FIGURES.filter((f) => f.start.position === 'closed');
  const toCorner = distanceToCorner(state.body.pos, state.wall, room);
  const nearCorner = toCorner < CORNER_ZONE;
  // Close to the end of a wall the couple must turn the corner.
  const mustTurn = cornerRule === 'strict' && toCorner < MUST_TURN;
  const out: Candidate[] = [];
  for (const figure of pool) {
    if (!levels.includes(figure.level)) continue;
    const options: { alignment: Eighths; corner: boolean }[] = mustTurn ? [] : [{ alignment: state.alignment, corner: false }];
    if (nearCorner) options.push({ alignment: normEighths(state.alignment + CORNER_SHIFT), corner: true });
    for (const opt of options) {
      const m = matchAlignment(figure, opt.alignment);
      if (!m) continue;
      const path = manPath(figure, state.body, m.adjust, state.last?.end.position);
      const wall = state.wall + (opt.corner ? 1 : 0);
      const lod = (lodOf(wall) * Math.PI) / 4;
      const end = path[path.length - 1]!;
      out.push({
        figure,
        adjust: m.adjust,
        corner: opt.corner,
        overshoot: path.reduce((worst, b) => Math.max(worst, overshoot(b.pos, room)), 0),
        fromWall: wallDistance(end.pos, wall, room),
        progress: (end.pos.x - state.body.pos.x) * Math.cos(lod) + (end.pos.y - state.body.pos.y) * Math.sin(lod),
      });
    }
  }
  return out;
}

export function appendFigure(routine: Routine, id: FigureId, levels: readonly Level[] = LEVELS, room: Room = DEFAULT_ROOM, cornerRule: CornerRule = 'strict'): Routine {
  // Take a corner whenever the figure can, so a lenient routine still travels around the room.
  const c = candidates(routine, levels, room, cornerRule)
    .filter((x) => x.figure.id === id)
    .sort((a, b) => Number(b.corner) - Number(a.corner))[0];
  if (!c) throw new Error(`${id} cannot follow here`);
  return { ...routine, entries: [...routine.entries, { figureId: id, adjust: c.adjust, corner: c.corner }] };
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function levelsUpTo(max: Level): Level[] {
  return LEVELS.slice(0, LEVELS.indexOf(max) + 1);
}

export interface GenerateOptions {
  seed: number;
  bars: number;
  levels: readonly Level[];
  room?: Room;
  start?: Body;
  first?: FigureId;
}

const beatsOf = (r: Routine): number => r.entries.reduce((sum, e) => sum + getFigure(e.figureId).steps.reduce((s, st) => s + st.beats, 0), 0);

const FAR_FROM_WALL = 2.5;

function weight(c: Candidate, recent: readonly FigureId[]): number {
  let w = 1 + Math.max(0, c.progress) * 0.4;
  if (recent.includes(c.figure.id)) w *= 0.3;
  if (c.corner) w *= 2;
  if (c.fromWall > FAR_FROM_WALL) w *= Math.exp(-(c.fromWall - FAR_FROM_WALL) * 2);
  return w;
}

/** Candidates in a weighted random order: safe ones first. */
function ordered(all: Candidate[], recent: readonly FigureId[], random: () => number): Candidate[] {
  const keyed = all.map((c) => ({ c, key: (c.overshoot > 0 ? 1 : 0) + Math.pow(random(), 1 / weight(c, recent)) * -1 }));
  keyed.sort((a, b) => a.key - b.key);
  return keyed.map((k) => k.c);
}

/**
 * A seeded random walk over the graph, backtracking out of dead ends. Each
 * choice is weighted towards progress along the LOD, taking corners, staying
 * near the wall and not repeating recent figures.
 */
export function generateRoutine(opts: GenerateOptions): Routine {
  const room = opts.room ?? DEFAULT_ROOM;
  const random = rng(opts.seed);
  const first = appendFigure({ start: opts.start ?? defaultStart(room), entries: [] }, opts.first ?? 'naturalTurn', opts.levels, room);
  let budget = 2000;
  let longest = first;

  const walk = (routine: Routine): Routine | undefined => {
    if (routine.entries.length > longest.entries.length) longest = routine;
    if (beatsOf(routine) >= opts.bars * 3) return routine;
    if (--budget < 0) return undefined;
    const recent = routine.entries.slice(-3).map((e) => e.figureId);
    for (const c of ordered(candidates(routine, opts.levels, room), recent, random)) {
      if (c.overshoot > 0.5) continue;
      const next = walk({ ...routine, entries: [...routine.entries, { figureId: c.figure.id, adjust: c.adjust, corner: c.corner }] });
      if (next) return next;
    }
    return undefined;
  };

  return walk(first) ?? longest;
}

export function routineTimeline(routine: Routine): Timeline {
  return buildTimeline(routine.entries, routine.start);
}
