import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

/** Places a unit-height, y-aligned mesh so it spans from `a` to `b`. */
export function span(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, stretch = true): void {
  tmp.subVectors(b, a);
  const length = tmp.length();
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  if (length > 1e-6) mesh.quaternion.setFromUnitVectors(UP, tmp.divideScalar(length));
  if (stretch) mesh.scale.set(1, length, 1);
}

/** Where a limb swells between its ends: `size` in metres at fraction `at` from `a`. */
export interface Bulge {
  size: number;
  at: number;
}

// Revolve the limb's radius profile about y, from y = -0.5 at `a` to 0.5 at `b`.
function limbGeometry(ra: number, rb: number, bulge: Bulge | undefined) {
  const k = bulge ? Math.log(0.5) / Math.log(bulge.at) : 1;
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const swell = bulge ? bulge.size * Math.sin(Math.PI * t ** k) : 0;
    points.push(new THREE.Vector2(ra + (rb - ra) * t + swell, t - 0.5));
  }
  return new THREE.LatheGeometry(points, 18);
}

/** A limb whose rounded ends stay round: its shaft is stretched, its caps are not. */
export class Capsule extends THREE.Group {
  private readonly body: THREE.Mesh;
  private readonly capA: THREE.Mesh;
  private readonly capB: THREE.Mesh;

  constructor(radiusA: number, radiusB: number, material: THREE.Material, bulge?: Bulge) {
    super();
    this.body = new THREE.Mesh(limbGeometry(radiusA, radiusB, bulge), material);
    this.capA = new THREE.Mesh(new THREE.SphereGeometry(radiusA, 18, 12), material);
    this.capB = new THREE.Mesh(new THREE.SphereGeometry(radiusB, 18, 12), material);
    for (const m of [this.body, this.capA, this.capB]) {
      m.castShadow = true;
      this.add(m);
    }
  }

  set(a: THREE.Vector3, b: THREE.Vector3): void {
    span(this.body, a, b);
    this.capA.position.copy(a);
    this.capB.position.copy(b);
  }
}
