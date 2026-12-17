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
const arm: Section[] = [
  [-.17,.009,.009],[-.13,.037,.035],[-.06,.046,.045],[.04,.049,.049],[.18,.048,.049],
  [.34,.043,.045],[.49,.041,.045],[.75,.035,.038],[.91,.031,.032],[1,.032,.032],
  [1.1,.032,.033],[1.24,.034,.035],[1.36,.033,.034],[1.65,.026,.026],[1.94,.018,.023],[2.03,.016,.022],
];
const sleeve: Section[] = [
  [-.19,.01,.01],[-.14,.042,.041],[-.07,.055,.055],[.05,.06,.06],[.2,.058,.059],
  [.4,.054,.055],[.46,.055,.056],[.47,.054,.055],[.47,.047,.051],
  ...arm.slice(6).map(([t,w,d]): Section => [t,w*1.16,d*1.15]),
];
const jacket: Section[] = [
  [-.24,.012,.015],[-.19,.046,.044],[-.1,.065,.061],[.06,.071,.066],
  [.25,.064,.062],[.58,.057,.059],[.86,.05,.051],[.95,.052,.054],
  [1,.051,.052],[1.1,.05,.052],[1.4,.047,.048],[1.83,.04,.042],
  [1.9,.041,.043],[1.9,.033,.035],[2.01,.033,.035],[2.025,.018,.022],
];
const gownSleeve: Section[] = [
  ...arm.slice(0, -2).map(([t,w,d]): Section => [t,w*1.08,d*1.08]),
  [1.89,.023,.026],[1.94,.024,.027],[1.98,.024,.027],[1.99,.015,.017],
];
const trousers: Section[] = [
  [-.15,.053,.063],[0,.083,.103],[.19,.088,.106],[.48,.081,.097],[.84,.069,.08],
  [.96,.067,.078],[1,.066,.077],[1.08,.07,.078],[1.19,.069,.075],[1.48,.067,.075],
  [1.86,.065,.074],[1.96,.067,.078],[2.01,.064,.075],[2.04,.063,.074],[2.04,.048,.058],
];
const wideLeg: Section[] = trousers.map(([t,w,d]) => {
  const extra = .014 * THREE.MathUtils.smoothstep(t, .4, 1.8);
  return [t, w + extra, d + extra];
});
const tights: Section[] = [
  [0,.027,.039],[.5,.048,.056],[.72,.058,.072],
  [.9,.047,.054],[1,.046,.052],[1.1,.043,.046],[1.24,.045,.051,-.008],[1.36,.047,.056,-.014],
  [1.5,.043,.051,-.014],[1.75,.031,.035,-.006],[1.92,.026,.03],[2.03,.026,.03],
];

// Fitted dance shorts with a folded hem just above the kneecap.
const shorts: Section[] = [
  [0,.027,.039],[.2,.047,.056],[.45,.054,.066],[.68,.059,.072],
  [.83,.053,.063],[.88,.054,.063],[.93,.053,.061],[.93,.047,.054],
  ...tights.slice(4),
];

const sides = 24;

/** One continuous surface with a bisecting cross section at the joint. */
export class Limb extends THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]> {
  private readonly profile: Section[];

  constructor(man: boolean, leg: boolean, material: THREE.Material, garment?: THREE.Material, competition = false) {
    super(new THREE.BufferGeometry(), garment && (man || leg) ? [garment, material] : garment && competition ? garment : material);
    if (leg) this.profile = man ? (competition ? wideLeg : trousers) : (garment ? shorts : tights);
    else if (competition) this.profile = man ? jacket : gownSleeve;
    else this.profile = man ? sleeve : arm;
    const indices = [];
    for (let row = 1; row < this.profile.length; row++) {
      for (let i = 0; i < sides; i++) {
        const a = row * sides + i, b = row * sides + (i + 1) % sides;
        indices.push(a - sides, b - sides, a, a, b - sides, b);
      }
    }
    this.geometry.setIndex(indices);
    if (!leg && (man || competition)) {
      const uv = [];
      for (const [t, w, d] of this.profile) {
        for (let i = 0; i < sides; i++) {
          const a = i * Math.PI * 2 / sides;
          uv.push(180 * (w * Math.sin(a) + .6 * d * Math.cos(a)), 54 * t);
        }
      }
      this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    if (this.profile === sleeve || this.profile === jacket || this.profile === shorts) {
      const hem = (this.profile === shorts ? 7 : competition ? 13 : 8) * sides * 6;
      this.geometry.addGroup(0, hem, 0);
      this.geometry.addGroup(hem, indices.length - hem, 1);
    }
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
        const crease = this.profile === trousers || this.profile === wideLeg ? 1 + .08 * Math.cos(a) ** 20 : 1;
        point.copy(centre).addScaledVector(axis, -w * Math.sin(a)).addScaledVector(front, shift + d * Math.cos(a) * crease);
        vertices.setXYZ(j++, point.x, point.y, point.z);
      }
    }
    vertices.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
