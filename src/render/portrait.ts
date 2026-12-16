import * as THREE from 'three';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import maleFace from './assets/male-head.ply?url';
import femaleFace from './assets/female-head.ply?url';
import maleHand from './assets/male-hand.ply?url';
import femaleHand from './assets/female-hand.ply?url';
import { fabric, oval } from './tailoring';

// Local, vertex-painted crops of the MakeHuman hm08 mesh. The head pivot is
// at eye height. Hand coordinates run from wrist to knuckles along +Y.
const loader = new PLYLoader();
async function loadPart(url: string) {
  const geometry = await loader.loadAsync(url);
  geometry.computeVertexNormals();
  return geometry;
}
const [hisFace, herFace, hisHand, herHand] = await Promise.all([
  loadPart(maleFace), loadPart(femaleFace), loadPart(maleHand), loadPart(femaleHand),
]);
const complexion = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });

// Curve the four fingers over the opposite palm, preserving the thickness
// of each finger as it wraps. The thumb opposes the fingers at the side.
function clasp(source: THREE.BufferGeometry, man: boolean) {
  const shape = source.clone();
  const vertices = shape.getAttribute('position');
  const scale = man ? 1 : .83;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i) / scale, y = vertices.getY(i) / scale, z = vertices.getZ(i) / scale;
    const thumb = THREE.MathUtils.smoothstep(z, .032, .051);
    const knuckle = (man ? .090 : .095) - .27 * Math.max(0, -z);
    const distance = Math.max(0, y - knuckle);
    const radius = man ? .026 : .022;
    const angle = distance / radius;
    const centre = .01 + .14 * Math.max(0, -z);
    // The relaxed mesh already has a little flexion at the fingertips.
    const depth = x - centre - distance * (.27 + distance * 3.8);
    const curl = distance > 0 ? 1 - thumb : 0;
    const opposition = thumb * THREE.MathUtils.smoothstep(y, .032, .084);
    vertices.setXYZ(i,
      scale * (THREE.MathUtils.lerp(x, centre + radius - (radius - depth) * Math.cos(angle), curl) - opposition * (man ? .013 : .020)),
      scale * (THREE.MathUtils.lerp(y, knuckle + (radius - depth) * Math.sin(angle), curl) - opposition * (man ? 0 : .012)),
      scale * z * (1 - .24 * THREE.MathUtils.smoothstep(y, .066, .125) + (man ? .08 : -.12) * opposition),
    );
  }
  shape.computeVertexNormals();
  return shape;
}

export function handModel(man: boolean, left: boolean) {
  const source = man ? hisHand : herHand;
  const hand = new THREE.Mesh(man === left ? clasp(source, man) : source, complexion);
  if (!left) hand.scale.x = -1;
  hand.castShadow = true;
  return hand;
}

// Sweep locks from a shaped hairline over the crown, with a side part
// on the short cut and ridges running back into the chignon on the long cut.
function hairModel(man: boolean) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const n = 224;
  const base = new THREE.Color(man ? 0x301e19 : 0x57291d);
  for (let row = 0; row <= 36; row++) {
    const t = row / 36;
    for (let j = 0; j < n; j++) {
      const a = j * Math.PI * 2 / n;
      const front = Math.cos(a);
      const temple = Math.exp(-(((front - 0.32) / 0.13) ** 2));
      const edge = 1.52 - 0.5 * front + 0.24 * temple + 0.32 * Math.max(0, -front)
        + 0.035 * Math.sin(a * 5) + 0.018 * Math.cos(11 * a);
      const v = edge * (1 - t);
      const sweep = a + (man ? -0.85 : 0.18) * Math.sin(Math.PI * t);
      const wave = Math.cos(26 * a + 2 * Math.sin(7 * a)) + 0.35 * Math.cos(93 * a);
      const part = Math.exp(-(((Math.sin(a) - 0.47) / 0.05) ** 2)) * Math.max(0, front);
      const quiff = man ? Math.max(0, front) * Math.sin(Math.PI * t) * (1 - part) : 0;
      const bulk = Math.min(1, row / 3) * (1 - t) * (0.002 * wave + 0.021 * quiff);
      const radius = Math.sin(v);
      const inset = row === 0 ? 0.016 : 0;
      positions.push(
        (0.084 + bulk - inset) * radius * Math.sin(sweep),
        0.006 + (0.121 + bulk + 0.013 * quiff - inset) * Math.cos(v),
        (0.119 + bulk - inset) * radius * Math.cos(sweep) - 0.006 * (1 - front),
      );
      const light = 1 + (0.29 * wave - 0.62 * part) * (1 - t);
      colors.push(base.r * light, base.g * light, base.b * light);
      if (row) {
        const k = row * n + j, l = row * n + (j + 1) % n;
        indices.push(k - n, l - n, k, k, l - n, l);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, side: THREE.DoubleSide }));
}

export function headModel(man: boolean, gold: THREE.Material) {
  const head = new THREE.Group();
  head.add(new THREE.Mesh(man ? hisFace : herFace, complexion), hairModel(man));
  const white = fabric(0xd8c9b9, 0.33), iris = fabric(man ? 0x513625 : 0x41514b, 0.24);
  const dark = fabric(0x201318), pearl = fabric(0xfff3dd, 0.24);
  for (const side of [-1, 1]) {
    const x = (man ? 0.0293 : 0.0289) * side;
    oval(head, white, x, -0.001, 0.076, 0.017, 0.016, 0.017);
    oval(head, iris, x, -0.001, 0.092, 0.0063, 0.0063, 0.0018);
    oval(head, dark, x, -0.001, 0.0933, 0.0033, 0.0033, 0.001);
    oval(head, pearl, x - 0.002, 0.001, 0.094, 0.001, 0.001, 0.0006);
    const depths = man ? [102, 102, 102, 101, 99, 97, 95, 91, 85] : [106, 105, 104, 102, 100, 96, 92, 87, 78];
    const path = depths.map((z, i) => new THREE.Vector3(
      side * (12 + 5 * i), (man ? 15 : 18) + 5 * Math.sin(i / 8.8 * Math.PI) - 4 * (i / 8.8) ** 4, z,
    ).multiplyScalar(0.001));
    const brow = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 20, man ? 0.0032 : 0.0023, 8);
    head.add(new THREE.Mesh(brow, fabric(man ? 0x36211a : 0x532c22)));
    if (!man) {
      oval(head, pearl, side * 0.075, -0.041, 0.009, 0.005, 0.005, 0.005);
      oval(head, gold, side * 0.075, -0.052, 0.009, 0.0015, 0.012, 0.0015);
      oval(head, pearl, side * 0.075, -0.065, 0.009, 0.006, 0.01, 0.006);
    }
  }
  if (!man) {
    const hair = fabric(0x462016, 0.46);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      oval(head, hair, 0.027 * Math.sin(a), 0.027 * Math.cos(a), -0.109, 0.028, 0.033, 0.04).rotation.z = 0.55 - a;
      oval(head, pearl, 0.054 * Math.sin(a), 0.054 * Math.cos(a), -0.104, 0.004, 0.004, 0.004);
    }
  }
  head.traverse(o => { o.castShadow = true; });
  return head;
}
