import { FIGURES, getFigure } from '../data/figures';
import { alignmentName, LEVELS, type Figure, type FigureId } from '../model/types';

const NS = 'http://www.w3.org/2000/svg';
const NODE_W = 232;
const NODE_H = 26;
const ROW = 33;
const COL = 262;
const TOP = 30;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

const eighthsText = (n: number): string => {
  if (n === 0) return 'no turn';
  const dirn = n > 0 ? 'L' : 'R';
  const a = Math.abs(n);
  const whole = Math.floor(a / 8);
  const rest = a % 8;
  const frac = rest === 0 ? '' : rest % 4 === 0 ? '1/2' : rest % 2 === 0 ? `${rest / 2}/4` : `${rest}/8`;
  return `${whole ? whole + (frac ? ' ' : '') : ''}${frac} ${dirn}`.trim();
};

export function figureDetails(f: Figure): string {
  const rows = f.steps
    .map(
      (s) =>
        `<tr><td>${s.count}</td><td>${s.man}</td><td>${s.lady}</td><td>${s.turn ? eighthsText(s.turn) : ''}</td><td>${s.sway ?? ''}</td></tr>`,
    )
    .join('');
  const follows = f.follows.map((id) => getFigure(id).name).join(', ');
  return `
    <h3>${f.name}</h3>
    <p><span class="chip ${f.level}">${f.level}</span> · starts ${f.start.alignments.map(alignmentName).join(' or ')},
      ${f.start.freeFoot}F free, ${f.start.position} · turn ${eighthsText(f.turn)}</p>
    ${f.note ? `<p class="note">${f.note}</p>` : ''}
    <table><thead><tr><th></th><th>Man</th><th>Lady</th><th>Turn</th><th>Sway</th></tr></thead><tbody>${rows}</tbody></table>
    <p><b>Followed by:</b> ${follows}</p>`;
}

export interface GraphView {
  update(current: FigureId | undefined, legal: ReadonlySet<FigureId>): void;
}

export function createGraphView(svg: SVGSVGElement, details: HTMLElement, onPick: (id: FigureId) => void): GraphView {
  const pos = new Map<FigureId, { x: number; y: number }>();
  let rows = 0;
  LEVELS.forEach((level, c) => {
    const figs = FIGURES.filter((f) => f.level === level);
    rows = Math.max(rows, figs.length);
    el('text', { x: c * COL + 4, y: 14, class: 'colhead' }, svg).textContent = level;
    figs.forEach((f, r) => pos.set(f.id, { x: c * COL, y: TOP + r * ROW }));
  });
  svg.setAttribute('viewBox', `-4 0 ${COL * (LEVELS.length - 1) + NODE_W + 8} ${TOP + rows * ROW + 4}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMin meet');

  const edgeLayer = el('g', {}, svg);
  const nodes = new Map<FigureId, SVGGElement>();
  let hover: FigureId | undefined;
  let state: { current: FigureId | undefined; legal: ReadonlySet<FigureId> } = { current: undefined, legal: new Set() };

  for (const f of FIGURES) {
    const p = pos.get(f.id)!;
    const g = el('g', { class: 'node', transform: `translate(${p.x},${p.y})` }, svg);
    el('rect', { width: NODE_W, height: NODE_H }, g);
    el('text', { x: 9, y: NODE_H / 2 + 1 }, g).textContent = f.name;
    g.addEventListener('mouseenter', () => {
      hover = f.id;
      render();
    });
    g.addEventListener('mouseleave', () => {
      hover = undefined;
      render();
    });
    g.addEventListener('click', () => {
      if (state.legal.has(f.id)) onPick(f.id);
    });
    nodes.set(f.id, g);
  }

  const curve = (from: FigureId, to: FigureId, cls: string) => {
    const a = pos.get(from)!;
    const b = pos.get(to)!;
    const y1 = a.y + NODE_H / 2;
    const y2 = b.y + NODE_H / 2;
    let d: string;
    if (b.x > a.x) {
      const x1 = a.x + NODE_W;
      d = `M${x1},${y1} C${x1 + 40},${y1} ${b.x - 40},${y2} ${b.x},${y2}`;
    } else if (b.x < a.x) {
      const x2 = b.x + NODE_W;
      d = `M${a.x},${y1} C${a.x - 40},${y1} ${x2 + 40},${y2} ${x2},${y2}`;
    } else {
      const x = a.x + NODE_W;
      const bulge = 30 + Math.abs(y2 - y1) * 0.15;
      d = `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x},${y2}`;
    }
    el('path', { d, class: `edge ${cls}` }, edgeLayer);
  };

  function render(): void {
    const focus = hover ?? state.current;
    edgeLayer.replaceChildren();
    const out = new Set(focus ? getFigure(focus).follows : []);
    const incoming = new Set(focus ? FIGURES.filter((f) => f.follows.includes(focus)).map((f) => f.id) : []);
    if (focus) {
      for (const id of out) curve(focus, id, 'out');
      for (const id of incoming) if (id !== focus) curve(id, focus, 'in');
    }
    for (const [id, g] of nodes) {
      g.classList.toggle('current', id === state.current);
      g.classList.toggle('next', out.has(id) && !state.legal.has(id));
      g.classList.toggle('legal', state.legal.has(id));
      g.classList.toggle('prev', incoming.has(id) && !out.has(id));
      g.classList.toggle('dim', !!focus && id !== focus && !out.has(id) && !incoming.has(id) && !state.legal.has(id));
    }
    details.innerHTML = focus ? figureDetails(getFigure(focus)) : '<p>Hover a figure for its chart.</p>';
  }

  return {
    update(current, legal) {
      state = { current, legal };
      render();
    },
  };
}
