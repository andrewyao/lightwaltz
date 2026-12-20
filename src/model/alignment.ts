import { EIGHTH } from '../motion/geometry';
import { alignmentName, normEighths, type Eighths } from './types';

/** The line of dance along wall `wall`, in radians. */
export const lodHeading = (wall: number): number => wall * 2 * EIGHTH;

/** A dancer's own alignment on a wall, rounded to the nearest named one. */
export function alignmentOf(heading: number, wall: number): Eighths {
  return normEighths(Math.round((heading - lodHeading(wall)) / EIGHTH));
}

const SPELLED: Record<string, string> = {
  LOD: 'line of dance',
  DC: 'diagonal to centre',
  DW: 'diagonal to wall',
  centre: 'the centre',
  wall: 'the wall',
};

/** An alignment without chart abbreviations, such as "Backing diagonal to wall". */
export function alignmentWords(a: Eighths): string {
  const [verb, where] = alignmentName(normEighths(a)).split(' ') as [string, string];
  return `${verb[0]!.toUpperCase()}${verb.slice(1)} ${SPELLED[where]}`;
}
