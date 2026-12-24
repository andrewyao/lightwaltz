import { FIGURES } from '../data/figures';
import type { Routine, RoutineEntry } from './routine';

/** A routine as a file, holding every choice that shapes the dance, for the Blender build. */
export const saveRoutine = ({ start, entries }: Routine): string => JSON.stringify({ lightwaltz: 1, start, entries }, null, 1);

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Reads a saved routine, or throws an error that says what is wrong with it. */
export function readRoutine(text: string): Routine {
  const data = JSON.parse(text) as { lightwaltz?: unknown; start?: Routine['start']; entries?: RoutineEntry[] };
  if (data?.lightwaltz !== 1) throw new Error('This is not a routine saved from Lightwaltz');
  const { start, entries } = data;
  if (!start || ![start.pos?.x, start.pos?.y, start.heading].every(finite)) throw new Error('The routine has no starting place');
  if (!Array.isArray(entries) || !entries.length) throw new Error('The routine has no figures');
  entries.forEach((e, i) => {
    if (!FIGURES.some((f) => f.id === e?.figureId)) throw new Error(`Figure ${i + 1} is unknown: ${String(e?.figureId)}`);
    if (!finite(e.adjust) || typeof e.corner !== 'boolean' || (e.veer !== undefined && !finite(e.veer))) throw new Error(`Figure ${i + 1} is damaged`);
  });
  return { start, entries };
}
