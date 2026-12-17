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
  const base = new THREE.Color(man ? 0x442c22 : 0x482321);
  for (let row = 0; row <= 36; row++) {
    const t = row / 36;
    for (let j = 0; j < n; j++) {
      const a = j * Math.PI * 2 / n;
      const front = Math.cos(a);
      const temple = Math.exp(-(((front - 0.32) / 0.13) ** 2));
      const edge = 1.52 - 0.5 * front + 0.24 * temple + 0.32 * Math.max(0, -front)
        + (man ? .11 : .045) * Math.sin(a * 5) + 0.018 * Math.cos(11 * a);
      const v = edge * (1 - t);
      const sweep = a + (man ? -0.85 : 0.18) * Math.sin(Math.PI * t);
      const wave = Math.cos(26 * a + 2 * Math.sin(7 * a)) + 0.35 * Math.cos(93 * a);
      const part = Math.exp(-(((Math.sin(a) - 0.47) / 0.05) ** 2)) * Math.max(0, front);
      const quiff = Math.max(0, front) * Math.sin(Math.PI * t) * (1 - part) * (man ? 1 : .58);
      const bulk = Math.min(1, row / 3) * (1 - t) * (0.0014 * wave + 0.016 * quiff + .003 * Math.sin(9*a + 3*t));
      const radius = Math.sin(v);
      const inset = row === 0 ? 0.016 : 0;
      positions.push(
        (0.084 + bulk - inset) * radius * Math.sin(sweep),
        0.006 + (0.121 + bulk + 0.013 * quiff - inset) * Math.cos(v),
        (0.119 + bulk - inset) * radius * Math.cos(sweep) - 0.006 * (1 - front),
      );
      const light = 1 + (0.21 * wave - 0.62 * part) * (1 - t);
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
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: man ? .69 : .47, side: THREE.DoubleSide }));
}

// Work in millimetres around the eyes, cheeks and corners of the mouth.
function studentFace(man: boolean) {
  const mesh = (man ? hisFace : herFace).clone();
  const p = mesh.getAttribute('position'), colors = mesh.getAttribute('color');
  const tone = new THREE.Color(), skin = new THREE.Color(man ? 0xcd9173 : 0xeaac8e);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i))*1000, y = p.getY(i)*1000, z = p.getZ(i)*1000;
    const front = THREE.MathUtils.smoothstep(z, 50, 80);
    const falloff = (cx: number, cy: number, w: number, h: number) =>
      front * Math.exp(-(((x-cx)/w)**2 + ((y-cy)/h)**2));
    const mouth = man ? -70 : -60;
    if (!man) {
      // Soften the jawline and lift the outer corners of the eyes.
      p.setX(i, p.getX(i) * (1 - .105 * falloff(46, -77, 36, 30)));
      p.setY(i, (y + 2.4 * falloff(45, 0, 12, 12))/1000);
    }
    const smile = falloff(25, mouth, 14, 15);
    const cheek = falloff(41, -32, 22, 22);
    p.setY(i, (p.getY(i)*1000 + smile * (man ? 2 : 3.5) + cheek * 2 + falloff(0, -103, 48, 21)*4)/1000);
    p.setZ(i, (z + cheek * 3 - smile * 1.5)/1000);
    tone.fromBufferAttribute(colors, i)
      .lerp(skin, .68 * falloff(30, 4, 23, 12))
      .lerp(skin, (man ? .32 : .08) * falloff(0, mouth, 32, 15));
    if (!man) {
      tone.lerp(new THREE.Color(0xc14b60), .19 * falloff(44, -26, 21, 14));
      tone.lerp(new THREE.Color(0x783841), .34 * falloff(35, 7, 17, 6));
    }
    tone.g *= 1 - .12 * cheek;
    colors.setXYZ(i, tone.r, tone.g, tone.b);
  }
  mesh.computeVertexNormals();
  return new THREE.Mesh(mesh, complexion);
}

// A spherical sector around the horizontal axis sweeps over the eyeball.
function eyelid(material: THREE.Material, upper: boolean) {
  const geometry = new THREE.SphereGeometry(.01785, 24, 32, Math.PI/2, Math.PI/2);
  geometry.rotateZ(-Math.PI/2);
  geometry.rotateX(-Math.PI/2);
  const lid = new THREE.Mesh(geometry, material);
  if (!upper) lid.scale.y = -1;
  return lid;
}

export function headModel(man: boolean) {
  const head = new THREE.Group();
  head.add(studentFace(man), hairModel(man));
  const lids: THREE.Mesh[] = [];
  const skin = fabric(man ? 0xc08469 : 0xe1a185, .79);
  const white = fabric(0xcdbcaf, .6), iris = fabric(man ? 0x614131 : 0x356659, .38);
  const dark = fabric(0x201318), pearl = new THREE.MeshBasicMaterial({color: 0xfff3dd});
  for (const side of [-1, 1]) {
    const x = (man ? 0.0293 : 0.0289) * side;
    const eye = new THREE.Group();
    head.add(eye);
    eye.position.set(x, -.0015, .075);
    oval(eye, white, 0, 0, 0, .017, .017, .017);
    oval(eye, iris, 0, 0, .0156, .006, .006, .0019);
    oval(eye, dark, 0, 0, man ? .01665 : .0173, .0032, .0032, .0008);
    oval(eye, pearl, -.002, .0016, man ? .0171 : .018, .001, .001, .0003);
    const upper = eyelid(skin, true), lower = eyelid(skin, false);
    const edge = new THREE.TorusGeometry(.01795, man ? .00065 : .00095, 6, 32, 1.95);
    edge.rotateZ((Math.PI - 1.95)/2);
    edge.rotateX(Math.PI/2);
    upper.add(new THREE.Mesh(edge, fabric(man ? 0x69382d : 0x2b1218)));
    eye.add(upper, lower);
    lids.push(upper);
    lower.rotation.x = .23;
    const depths = man ? [102, 102, 102, 101, 99, 97, 95, 91, 85] : [106, 105, 104, 102, 100, 96, 92, 87, 78];
    const path = depths.map((z, i) => new THREE.Vector3(
      side * (12 + 5 * i), (man ? 15 : 17) + 3 * Math.sin(i / 8.8 * Math.PI) - 4 * (i / 8.8) ** 4, z,
    ).multiplyScalar(0.001));
    const brow = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 20, man ? 0.0023 : 0.0018, 8);
    if (!man) {
      const vertices = brow.getAttribute('position');
      const arch = new THREE.CatmullRomCurve3(path);
      for (let i = 0; i < vertices.count; i++) {
        const t = Math.floor(i / 9) / 20;
        const v = new THREE.Vector3().fromBufferAttribute(vertices, i);
        v.lerp(arch.getPointAt(t), .98*t**3 + .55*(1-t)**14);
        vertices.setXYZ(i, v.x, v.y + .002*Math.sin(Math.PI*t*t), v.z);
      }
      brow.computeVertexNormals();
    }
    head.add(new THREE.Mesh(brow, fabric(man ? 0x59382b : 0x512624)));
  }

  // Loose, tapered locks break up the hairline around the temples.
  const hair = fabric(man ? 0x40291e : 0x492320, man ? .65 : .43);
  function lock(points: number[][], width: number) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x,y,z]) =>
      new THREE.Vector3(x,y,z).multiplyScalar(.001)));
    const shape = new THREE.TubeGeometry(curve, 20, width, 8);
    const vertices = shape.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      const t = Math.floor(i/9)/20;
      const v = new THREE.Vector3().fromBufferAttribute(vertices, i).lerp(curve.getPointAt(t), t*t);
      vertices.setXYZ(i, v.x, v.y, v.z);
    }
    shape.computeVertexNormals();
    head.add(new THREE.Mesh(shape, hair));
  }
  for (const side of [-1,1]) {
    lock([[side*55,77,61],[side*74,46,45],[side*77,21,29],[side*72,-10,35]], .005);
    if (!man) {
      lock([[side*52,64,55],[side*75,30,52],[side*74,-5,54],[side*69,-37,42]], .002);
    }
  }
  if (man) {
    lock([[30,90,55],[8,81,88],[-24,66,93],[-53,47,62]], .010);
    lock([[42,83,52],[24,73,88],[0,61,98],[-28,51,84]], .007);
  } else {
    // Side-swept waves, pearl drops and a crescent comb around the bun.
    for (let i = 0; i < 4; i++) {
      lock([[37,86+i*4,65],[13,67+i*6,99-i*3],[-24,55+i*6,99-i*3],
        [-57,53+i*4,76-i*3],[-75,41,33],[-78,31,-9]], .008);
    }
    const tie = fabric(0x872046);
    const gold = new THREE.MeshStandardMaterial({ color: 0xffcf82, metalness: .42, roughness: .26 });
    const nacre = fabric(0xfff1dd, .22);
    for (const side of [-1,1]) {
      oval(head, gold, side*.077,-.039,.009,.006,.006,.006);
      oval(head, gold, side*.078,-.048,.009,.0014,.01,.0014);
      oval(head, nacre, side*.078,-.059,.009,.0055,.009,.0055);
    }
    for (let i = -8; i <= 8; i++) {
      const a = i * .18, r = i % 2 ? .003 : .005;
      oval(head, i % 2 ? gold : nacre, .055*Math.sin(a), .081-.056*Math.cos(a), -.122, r,r,r);
    }
    oval(head, tie, 0, .067, -.102, .043,.042,.035);
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI * 2 / 9;
      oval(head, hair, .022*Math.sin(a), .08+.023*Math.cos(a), -.123, .032,.039,.042).rotation.z = .55-a;
    }
  }
  head.traverse(o => { o.castShadow = true; });
  function animate(beat: number) {
    // Independent blink timing remains repeatable when scrubbing.
    const phase = (beat + (man ? 3 : 1)) % (man ? 6.7 : 5.9);
    const blink = 1 - THREE.MathUtils.smoothstep(Math.abs(phase - .2), .02, .19);
    for (const lid of lids) lid.rotation.x = (man ? -.245 : -.31) * (1 - blink) + .265 * blink;
  }
  animate(0);
  return { head, animate };
}
