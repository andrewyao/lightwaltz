/** Floor-plane geometry. x runs along the first LOD, y towards the centre of the room. */
export interface Vec2 {
  x: number;
  y: number;
}

export interface Body {
  pos: Vec2;
  /** Facing angle in radians, counter-clockwise from +x. */
  heading: number;
}

export const EIGHTH = Math.PI / 4;

export const v2 = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => len(sub(a, b));
export const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const dir = (angle: number): Vec2 => ({ x: Math.cos(angle), y: Math.sin(angle) });

/** Point at `fwd` metres ahead and `left` metres to the left of a body. */
export function local(body: Body, fwd: number, left: number): Vec2 {
  const f = dir(body.heading);
  return { x: body.pos.x + f.x * fwd - f.y * left, y: body.pos.y + f.y * fwd + f.x * left };
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const smoothstep = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/** Wrap an angle into (-π, π]. */
export function wrapAngle(a: number): number {
  let x = a % (2 * Math.PI);
  if (x <= -Math.PI) x += 2 * Math.PI;
  if (x > Math.PI) x -= 2 * Math.PI;
  return x;
}
