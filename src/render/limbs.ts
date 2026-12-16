import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

export function span(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  tmp.subVectors(b, a);
  const length = tmp.length();
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  if (length > 1e-6) mesh.quaternion.setFromUnitVectors(UP, tmp.divideScalar(length));
  mesh.scale.set(1, length, 1);
}

// Distance along the limb (0 = shoulder/hip, 1 = elbow/knee, 2 = wrist/ankle),
// cross section in metres, and optional offset toward the outside of the bend.
type Section = [number, number, number, number?];
const sleeve: Section[] = [
  [-.2,.006,.006],[-.16,.041,.041],[-.09,.057,.058],[0,.064,.064],[.2,.066,.064],
  [.46,.062,.061],[.8,.052,.053],[.91,.054,.055],[1,.051,.052],[1.1,.053,.053],
  [1.23,.05,.051],[1.55,.046,.047],[1.91,.039,.041],[1.92,.029,.032],
];
const arm: Section[] = [
  [-.17,.009,.009],[-.13,.037,.035],[-.06,.046,.045],[.04,.049,.049],[.18,.048,.049],
  [.34,.043,.045],[.49,.041,.045],[.75,.035,.038],[.91,.031,.032],[1,.032,.032],
  [1.1,.032,.033],[1.24,.034,.035],[1.36,.033,.034],[1.65,.026,.026],[1.94,.018,.023],[2.03,.016,.022],
];
const trousers: Section[] = [
  [-.15,.053,.063],[0,.083,.103],[.19,.088,.106],[.48,.081,.097],[.84,.069,.08],
  [.96,.067,.078],[1,.066,.077],[1.08,.07,.078],[1.19,.069,.075],[1.48,.067,.075],
  [1.86,.065,.074],[1.96,.067,.078],[2.01,.064,.075],[2.04,.063,.074],[2.04,.048,.058],
];
const tights: Section[] = [
  // The upper thigh stays inside the opaque part of the skirt.
  [0,.027,.039],[.5,.048,.056],[.72,.058,.072],
  [.9,.047,.054],[1,.046,.052],[1.1,.043,.046],[1.24,.045,.051,-.008],[1.36,.047,.056,-.014],
  [1.5,.043,.051,-.014],[1.75,.031,.035,-.006],[1.92,.026,.03],[2.03,.026,.03],
];

const sides = 24;

/** One continuous surface with a bisecting cross section at the joint. */
export class Limb extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  private readonly profile: Section[];

  constructor(man: boolean, leg: boolean, material: THREE.Material) {
    super(new THREE.BufferGeometry(), material);
    this.profile = leg ? man ? trousers : tights : man ? sleeve : arm;
    const indices = [];
    for (let row = 1; row < this.profile.length; row++) {
      for (let i = 0; i < sides; i++) {
        const a = row * sides + i, b = row * sides + (i + 1) % sides;
        indices.push(a - sides, b - sides, a, a, b - sides, b);
      }
    }
    this.geometry.setIndex(indices);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.profile.length * sides * 3), 3));
    this.castShadow = true;
    this.frustumCulled = false;
  }

  fit(root: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3) {
    this.position.copy(root);
    const upper = mid.clone().sub(root), lower = end.clone().sub(mid);
    const axis = upper.clone().cross(lower).normalize();
    const point = new THREE.Vector3(), centre = new THREE.Vector3(), front = new THREE.Vector3();
    const vertices = this.geometry.getAttribute('position');
    let j = 0;
    for (const [t, w, d, shift = 0] of this.profile) {
      centre.copy(upper).multiplyScalar(Math.min(1, t)).addScaledVector(lower, Math.max(0, t - 1));
      front.copy(upper).lerp(lower, THREE.MathUtils.smoothstep(t, .82, 1.18)).cross(axis).normalize();
      for (let i = 0; i < sides; i++) {
        const a = i * Math.PI * 2 / sides;
        const crease = this.profile === trousers ? 1 + .08 * Math.cos(a) ** 20 : 1;
        point.copy(centre).addScaledVector(axis, -w * Math.sin(a)).addScaledVector(front, shift + d * Math.cos(a) * crease);
        vertices.setXYZ(j++, point.x, point.y, point.z);
      }
    }
    vertices.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
