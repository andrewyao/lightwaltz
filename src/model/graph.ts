import { FIGURES, getFigure } from '../data/figures';
import { ladyFootOf } from '../motion/choreography';
import { normEighths, type Eighths, type Figure, type FigureId, type Foot, type Level, type Position, type Step } from './types';

/** How far an alignment may be under- or over-turned to start the next figure. */
export const ALIGNMENT_TOLERANCE = 1;
/** At a corner the LOD turns 1/4 left, so every alignment drops by 2 eighths. */
export const CORNER_SHIFT = -2;

export interface Edge {
  from: FigureId;
  to: FigureId;
}

export function edges(figures: readonly Figure[] = FIGURES): Edge[] {
  return figures.flatMap((f) => f.follows.map((to) => ({ from: f.id, to })));
}

/** Whether a figure can be danced from position `end`. */
export function positionCompatible(end: Position, to: Figure): boolean {
  const start = to.start.position;
  if (start === end || to.start.resolvesFrom?.includes(end)) return true;
  // Outside-partner and wing positions resolve into closed on the next step.
  return start === 'closed' && (end === 'outside' || end === 'wing');
}

/**
 * The start alignment of `figure` closest to `alignment`, and how much turn
 * the dancers must add to reach it. Undefined if none is within tolerance.
 */
export function matchAlignment(figure: Figure, alignment: Eighths): { start: Eighths; adjust: Eighths } | undefined {
  let best: { start: Eighths; adjust: Eighths } | undefined;
  for (const start of figure.start.alignments) {
    const adjust = normEighths(start - alignment);
    if (Math.abs(adjust) <= ALIGNMENT_TOLERANCE && (!best || Math.abs(adjust) < Math.abs(best.adjust))) {
      best = { start, adjust };
    }
  }
  return best;
}

/** Whether `to` may be danced straight after `from`, ignoring alignment. */
export function stateCompatible(from: Figure, to: Figure): boolean {
  return from.end.freeFoot === to.start.freeFoot && positionCompatible(from.end.position, to);
}

/**
 * Whether some normal start alignment of `from` leads to a normal start of
 * `to`, either on the same wall or after the LOD turns at a corner.
 */
export function alignmentCompatible(from: Figure, to: Figure): boolean {
  return from.start.alignments.some((a) => {
    const end = a + from.turn;
    return matchAlignment(to, end) !== undefined || matchAlignment(to, end + CORNER_SHIFT) !== undefined;
  });
}

export interface ValidationProblem {
  kind: 'unknown-figure' | 'foot' | 'position' | 'alignment' | 'unreachable' | 'dead-end' | 'step-order' | 'weight-change';
  message: string;
}

const ENTRY_FIGURES: FigureId[] = ['preparationStep', 'closedChangeLF', 'naturalTurn'];

export function validate(figures: readonly Figure[] = FIGURES): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const byId = new Map(figures.map((f) => [f.id, f]));

  for (const f of figures) {
    problems.push(...validateStepOrder(f));
    problems.push(...validateWeightChanges(f.id, f.steps, f.istdWithoutWeight));
    if (f.follows.length === 0) problems.push({ kind: 'dead-end', message: `${f.id} has no follows` });
    for (const toId of f.follows) {
      const to = byId.get(toId);
      if (!to) {
        problems.push({ kind: 'unknown-figure', message: `${f.id} -> ${toId}: unknown figure` });
        continue;
      }
      if (f.end.freeFoot !== to.start.freeFoot) {
        problems.push({
          kind: 'foot',
          message: `${f.id} -> ${to.id}: ends with ${f.end.freeFoot}F free but ${to.id} starts with ${to.start.freeFoot}F`,
        });
      }
      if (!positionCompatible(f.end.position, to)) {
        problems.push({
          kind: 'position',
          message: `${f.id} -> ${to.id}: ends in ${f.end.position} but ${to.id} starts in ${to.start.position}`,
        });
      }
      const join = [f.steps.at(-1)!, to.steps[0]!];
      problems.push(...validateWeightChanges(`${f.id} -> ${to.id}`, join, f.istdWithoutWeight));
      if (!alignmentCompatible(f, to)) {
        problems.push({ kind: 'alignment', message: `${f.id} -> ${to.id}: no start alignment of ${f.id} ends where ${to.id} can start` });
      }
    }
  }

  const reached = new Set<FigureId>();
  const queue = ENTRY_FIGURES.filter((id) => byId.has(id));
  while (queue.length) {
    const id = queue.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    for (const next of byId.get(id)!.follows) if (byId.has(next)) queue.push(next);
  }
  for (const f of figures) {
    if (!reached.has(f.id)) problems.push({ kind: 'unreachable', message: `${f.id} cannot be reached from ${ENTRY_FIGURES.join(' or ')}` });
  }
  return problems;
}

const other = (f: Foot): Foot => (f === 'L' ? 'R' : 'L');

/**
 * Within a figure each dancer must move the free foot. The lady starts and
 * ends with the opposite foot free to the man, so figures chain for both.
 */
function validateStepOrder(f: Figure): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  let free = f.start.freeFoot;
  let ladyFree = other(free);
  f.steps.forEach((s, i) => {
    if (s.foot !== free) {
      problems.push({ kind: 'step-order', message: `${f.id} step ${i + 1}: man moves ${s.foot}F but ${free}F is free` });
    }
    if (s.weight) free = other(s.foot);
    const lady = ladyFootOf(s);
    if (lady !== ladyFree) {
      problems.push({ kind: 'step-order', message: `${f.id} step ${i + 1}: lady moves ${lady}F but ${ladyFree}F is free` });
    }
    if (!s.lady.includes('without weight')) ladyFree = other(lady);
  });
  if (ladyFree !== other(free)) {
    problems.push({ kind: 'step-order', message: `${f.id}: lady ends with ${ladyFree}F free, man with ${free}F` });
  }
  return problems;
}

interface Move {
  foot: Foot;
  weight: boolean;
}

/** Each dancer's foot movements in order. A hold moves no foot. */
function moves(steps: readonly Step[]): Record<'man' | 'lady', Move[]> {
  return {
    man: steps.filter((s) => !s.manHolds).map((s) => ({ foot: s.foot, weight: s.weight })),
    lady: steps.map((s) => ({ foot: ladyFootOf(s), weight: !s.lady.includes('without weight') })),
  };
}

/**
 * Every step changes weight, so a step on one foot is followed by the
 * other foot, within a figure and from one figure to the next. Only a
 * figure whose ISTD chart has a step without weight may skip it: that foot
 * then steps again, taking weight.
 */
function validateWeightChanges(where: string, steps: readonly Step[], istdWithoutWeight = false): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  for (const [who, list] of Object.entries(moves(steps))) {
    list.forEach((m, i) => {
      if (!m.weight && !istdWithoutWeight) {
        problems.push({ kind: 'weight-change', message: `${where}: the ${who} steps on the ${m.foot}F without weight, which only an ISTD chart may do` });
      }
      const prev = list[i - 1];
      if (prev && prev.foot === m.foot && (prev.weight || !m.weight)) {
        problems.push({ kind: 'weight-change', message: `${where}: the ${who} moves the ${m.foot}F twice without a change of weight` });
      }
    });
  }
  return problems;
}

/** Figures that may follow `id`, restricted to the given levels. */
export function successors(id: FigureId, levels: readonly Level[]): Figure[] {
  return getFigure(id)
    .follows.map(getFigure)
    .filter((f) => levels.includes(f.level));
}
