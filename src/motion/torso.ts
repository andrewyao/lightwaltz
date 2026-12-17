import { MathUtils, Vector3 } from 'three';
import type { Skeleton } from './pose';

export const WAIST_HEIGHT = .14;
export type Ring = [height: number, width: number, depth: number, forward?: number];

export const bodice: Ring[] = [
  [-.025,.15,.102],[.04,.14,.098],[.09,.129,.096],[.14,.117,.09],
  [.19,.124,.096],[.229,.139,.104,.005],[.26,.15,.12,.012],[.29,.157,.128,.014],
  [.312,.159,.127,.013],[.329,.162,.119,.011],[.35,.164,.102,.008],
  [.365,.17,.092,.004],[.39,.181,.081],[.409,.172,.072],[.425,.125,.062],[.441,.044,.042],
];

// The neckline reshapes the rings on both sides of the shoulder blade.
export function section(rings: Ring[], row: number, a: number, dress: boolean) {
  const [y, w, d, z = 0] = rings[row]!;
  let width = w, depth = d, height = y, offset = z;
  // Bend two continuous rings into the neckline. Interpolate the
  // underlying ribcage profile at the new height to keep a smooth fit.
  if (dress && row > 3 && row < 12) {
    const edge = Math.cos(a) >= 0 ? .331 + .031 * Math.sin(a) : .362 - .042 * Math.cos(a) ** 2;
    height = row <= 8 ? MathUtils.lerp(.14, edge, (row - 3) / 5)
      : MathUtils.lerp(edge + .006, .39, (row - 9) / 3);
    const hi = rings.findIndex(([h]) => h >= height);
    const low = rings[hi - 1]!, high = rings[hi]!;
    const u = (height - low[0]) / (high[0] - low[0]);
    width = MathUtils.lerp(low[1], high[1], u);
    depth = MathUtils.lerp(low[2], high[2], u);
    offset = MathUtils.lerp(low[3] ?? 0, high[3] ?? 0, u);
  }
  return { width, depth, height, offset };
}

export type Torso = Pick<Skeleton, 'pelvis' | 'waist' | 'chest' | 'neck' | 'lHip' | 'rHip' | 'lShoulder' | 'rShoulder'>;

// Evaluate the same curved spine for contact points and garment vertices.
// Reuse the basis for every vertex at a given height.
export function torsoFrame(s: Torso, height: number) {
  const left = s.lHip.clone().sub(s.rHip).normalize();
  const across = s.lShoulder.clone().sub(s.rShoulder).normalize();
  const lumbar = s.waist.clone().sub(s.pelvis);
  const ribs = s.chest.clone().sub(s.waist);
  const neck = s.neck.clone().sub(s.chest).normalize();
  const base = lumbar.clone().divideScalar(WAIST_HEIGHT);
  const length = height - WAIST_HEIGHT;
  const x = new Vector3(), z = new Vector3();
  const centre = new Vector3(), tangent = new Vector3();
  // A cubic spine passes through the waist and shoulder joints. Its
  // tangents match the lower back and neck, including during sway.
  function at(y: number) {
    const u = (y - WAIST_HEIGHT) / length;
    if (u <= 0) {
      centre.copy(base).multiplyScalar(y);
      tangent.copy(base);
    } else if (u >= 1) {
      centre.copy(lumbar).add(ribs).addScaledVector(neck, y - height);
      tangent.copy(neck);
    } else {
      centre.copy(lumbar).addScaledVector(ribs, u*u*(3 - 2*u))
        .addScaledVector(base, length*u*(1-u)**2).addScaledVector(neck, length*u*u*(u-1));
      tangent.copy(ribs).multiplyScalar(6*u*(1-u)/length)
        .addScaledVector(base, (1-u)*(1-3*u)).addScaledVector(neck, u*(3*u-2));
    }
    x.copy(left).lerp(across, MathUtils.smoothstep(y, 0.04, height)).normalize();
    z.crossVectors(x, tangent).normalize();
  }
  function point(out: Vector3, across: number, forward: number) {
    return out.copy(centre).addScaledVector(x, across).addScaledVector(z, forward);
  }
  return { at, point };
}
