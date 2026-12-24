import { MathUtils, Matrix4, Vector3 } from 'three';
import type { Skeleton } from './pose';

export const WAIST_HEIGHT = .14;
/** Heights of the rig's spine bones above the pelvis, matched by `build.py`. The second is the waist. */
export const SPINE = [.07, WAIST_HEIGHT, .22, .30, .38] as const;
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

export type Torso = Pick<Skeleton, 'pelvis' | 'waist' | 'chest' | 'neck' | 'lHip' | 'rHip' | 'lClavicle' | 'rClavicle'>;

/** Inner end of each clavicle, sideways from the chest joint. */
export const CLAVICLE_ROOT = .03;

/** A bone frame: +Y along the bone, +Z normal to the plane of `across` and Y. */
export function basis(out: Matrix4, origin: Vector3, across: Vector3, along: Vector3) {
  const y = along.clone().normalize();
  const z = across.clone().cross(y).normalize();
  return out.makeBasis(y.clone().cross(z), y, z).setPosition(origin);
}

/** The clavicle's bone frame, whose X axis faces forward. */
export function clavicleFrame(out: Matrix4, s: Torso & Pick<Skeleton, 'lShoulder' | 'rShoulder'>, side: 'l' | 'r') {
  const root = s[`${side}Clavicle`];
  const front = s.lClavicle.clone().sub(s.rClavicle).cross(s.neck.clone().sub(s.chest));
  return basis(out, root, front, s[`${side}Shoulder`].clone().sub(root));
}

/**
 * Share of a torso vertex that follows the clavicle. It is confined to the
 * cap of the shoulder, so the back his palm rests on stays with the ribs.
 */
export function shoulderShare(x: number, y: number, height: number) {
  return MathUtils.smoothstep(Math.abs(x), .13, .19) * MathUtils.smoothstep(y, height - .14, height - .02);
}

/** A torso vertex in its clavicle's frame, with the clavicle level and square. */
export function shoulderPoint(out: Vector3, x: number, y: number, z: number, height: number) {
  const side = Math.sign(x);
  return out.set(z, side * x - CLAVICLE_ROOT, side * (y - height));
}

// Evaluate the same curved spine for contact points and garment vertices.
// Reuse the basis for every vertex at a given height.
export function torsoFrame(s: Torso, height: number) {
  const left = s.lHip.clone().sub(s.rHip).normalize();
  const across = s.lClavicle.clone().sub(s.rClavicle).normalize();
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
  /** The frame at the current height, for a bone. */
  function joint() {
    return { origin: centre.clone().add(s.pelvis), across: x, along: tangent };
  }
  return { at, point, joint };
}
