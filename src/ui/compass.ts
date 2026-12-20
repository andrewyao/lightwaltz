import { alignmentOf, alignmentWords } from '../model/alignment';
import { wallDistance, type Room } from '../model/routine';
import type { Role } from '../model/types';
import { EIGHTH } from '../motion/geometry';
import type { DancerView } from '../motion/pose';
import { el } from './svg';

const DEGREES = 180 / Math.PI;

export interface Compass {
  update(role: Role, dancer: DancerView, wall: number): void;
}

/** A small map of the room from above: the line of dance, and which way the learner faces. */
export function createCompass(root: HTMLElement, room: Room): Compass {
  const { width: w, depth: d } = room;
  const svg = el('svg', { viewBox: `${-w / 2 - 0.5} ${-d / 2 - 0.5} ${w + 1} ${d + 1}`, role: 'img' });
  el('rect', { x: -w / 2, y: -d / 2, width: w, height: d, rx: 0.4, class: 'floor' }, svg);
  el('text', { x: 0, y: 0, class: 'centre' }, svg).textContent = 'centre';
  // Walls in the order they are danced. The map's y axis points down.
  const walls = [0, 1, 2, 3].map((wall) => {
    const angle = wall * 2 * EIGHTH;
    const inset = wallDistance({ x: 0, y: 0 }, wall, room) - 0.9;
    const half = wallDistance({ x: 0, y: 0 }, wall + 1, room) - 2.2;
    const g = el('g', { class: 'wall', transform: `rotate(${-angle * DEGREES}) translate(0 ${inset})` }, svg);
    el('path', { d: `M${-half} 0H${half}M${half - 0.8} -0.6L${half} 0L${half - 0.8} 0.6` }, g);
    return g;
  });
  const you = el('path', { d: 'M2 0L-1 0.8L-0.6 0L-1 -0.8Z' }, svg);
  const label = document.createElement('p');
  const name = document.createElement('small');
  name.textContent = 'You are';
  const words = document.createElement('span');
  label.append(name, words);
  root.replaceChildren(svg, label);

  return {
    update(role, dancer, wall) {
      const text = alignmentWords(alignmentOf(dancer.heading, wall)).toLowerCase();
      walls.forEach((g, i) => g.classList.toggle('current', i === wall));
      you.setAttribute('class', `you ${role}`);
      you.setAttribute('transform', `translate(${dancer.floor.x} ${dancer.floor.z}) rotate(${-dancer.heading * DEGREES})`);
      if (words.textContent === text) return;
      words.textContent = text;
      svg.setAttribute('aria-label', `Map of the room. The line of dance runs counter-clockwise. You are ${text}.`);
    },
  };
}
