import * as THREE from 'three';
import { LADY, MAN, TOE_HEIGHT, WAIST_HEIGHT, type Skeleton } from '../motion/pose';

export const fabric = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
// A small repeating twill softens highlights on tailored fabric at close range.
const twill = new THREE.DataTexture(new Uint8Array([
  255,255,255,255, 239,239,239,255,
  239,239,239,255, 255,255,255,255,
]), 2, 2);
twill.wrapS = twill.wrapT = THREE.RepeatWrapping;
twill.generateMipmaps = true;
twill.minFilter = THREE.LinearMipMapLinearFilter;
twill.magFilter = THREE.LinearFilter;
twill.needsUpdate = true;

const sphere = new THREE.SphereGeometry(1, 24, 16);


export function oval(parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const part = new THREE.Mesh(sphere, material);
  part.scale.set(rx, ry, rz);
  part.position.set(x, y, z);
  part.castShadow = true;
  parent.add(part);
  return part;
}

// Local +X points across the shoulders to the dancer's left, +Z forward.
export function orient(obj: THREE.Object3D, left: THREE.Vector3, vertical: THREE.Vector3) {
  const front = left.clone().cross(vertical).normalize();
  const across = vertical.clone().cross(front).normalize();
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, vertical.clone().normalize(), front));
}

type Ring = [height: number, width: number, depth: number, forward?: number];

export function loft(rings: Ring[], dress = false) {
  const n = 64;
  const vertices: number[] = [], triangles: number[][] = [[], [], []];
  rings.forEach(([y, w, d, z = 0], row) => {
    for (let i = 0; i < n; ++i) {
      const k = Math.min(i, n - i);
      const a = k * Math.PI / 32;
      let width = w, depth = d, height = y, offset = z;
      // Bend two continuous rings into the neckline. Interpolate the
      // underlying ribcage profile at the new height to keep a smooth fit.
      if (dress && row > 3 && row < 12) {
        const edge = Math.cos(a) >= 0 ? .331 + .031 * Math.sin(a) : .362 - .042 * Math.cos(a) ** 2;
        height = row <= 8 ? THREE.MathUtils.lerp(.14, edge, (row - 3) / 5)
          : THREE.MathUtils.lerp(edge + .006, .39, (row - 9) / 3);
        const hi = rings.findIndex(([h]) => h >= height);
        const low = rings[hi - 1]!, high = rings[hi]!;
        const u = (height - low[0]) / (high[0] - low[0]);
        width = THREE.MathUtils.lerp(low[1], high[1], u);
        depth = THREE.MathUtils.lerp(low[2], high[2], u);
        offset = THREE.MathUtils.lerp(low[3] ?? 0, high[3] ?? 0, u);
      }
      vertices.push((i > 32 ? -1 : 1) * Math.sin(a) * width, height, offset + Math.cos(a) * depth);
      if (row > 0) {
        const j = row * n + i, next = row * n + (i + 1) % n;
        const panel = Math.min(i, n - i - 1);
        const strap = Math.abs(panel - 15.5) < 8;
        const material = dress ? (row === 3 || row === 9 ? 2 : row > 9 && !strap ? 1 : 0)
          : 0;
        triangles[material]!.push(j - n, next - n, j, j, next - n, next);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(triangles.flat());
  let start = 0;
  triangles.forEach((group, i) => {
    if (group.length) geometry.addGroup(start, group.length, i);
    start += group.length;
  });
  geometry.computeVertexNormals();
  return geometry;
}

// Inset shirt, tie and satin lapels share the jacket’s spine deformation.
// Widths are measured from the centre seam at each chest ring.
function dressFront(shape: THREE.BufferGeometry) {
  const surface = shape.getAttribute('position');
  const vertices = Array.from(surface.array);
  const indices = Array.from(shape.getIndex()!.array);
  function panel(material: number, rows: [number, number, number][], lift: number) {
    const start = indices.length;
    for (const sign of [-1, 1]) {
      rows.forEach(([row, inner, outer], j) => {
        const k = row * 64;
        const radius = surface.getX(k + 16);
        const depth = surface.getZ(k) - surface.getZ(k + 16);
        for (let i = 0; i <= 6; i++) {
          const x = sign * THREE.MathUtils.lerp(inner, outer, i / 6);
          const z = surface.getZ(k + 16) + depth * Math.sqrt(1 - (x/radius)**2);
          const v = vertices.length / 3;
          vertices.push(x, surface.getY(k), z + lift);
          if (i && j) {
            const a = v - 8, b = sign > 0 ? v - 7 : v - 1, c = sign > 0 ? v - 1 : v - 7;
            indices.push(a,b,v, a,v,c);
          }
        }
      });
    }
    shape.addGroup(start, indices.length - start, material);
  }
  panel(1, [[7,0,.002],[8,0,.027],[9,0,.045],[10,0,.055],[11,0,.064],
    [12,0,.072],[13,0,.074],[14,0,.066],[15,0,.06]], .002);
  panel(2, [[6,0,.002],[7,.001,.046],[8,.026,.086],[9,.044,.113],[10,.054,.125],
    [11,.063,.131],[11,.064,.108],[12,.071,.129],[13,.073,.109],[14,.065,.085]], .004);
  panel(3, [[7,0,.001],[8,0,.019],[9,0,.017],[10,0,.014],[11,0,.012],
    [12,0,.011],[13,0,.019],[14,0,.015]], .006);
  shape.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  shape.setIndex(indices);
  shape.deleteAttribute('normal');
}

export class Bodice extends THREE.Mesh<THREE.BufferGeometry, THREE.Material[]> {
  private readonly rest: THREE.BufferAttribute;
  private readonly height: number;

  constructor(man: boolean, material: THREE.Material, skin: THREE.Material, linen?: THREE.Material) {
    const shape = loft(man ? [
      [linen ? -.125 : -.044,.19,.138,-.005],[linen ? -.09 : -.029,.19,.138,-.005],[.023,.18,.127],
      [.055,.169,.118],[.078,.175,.12,.002],[.093,.168,.117],[.15,.158,.112],
      [.24,.17,.119,.004],[.315,.193,.131,.016],[.367,.209,.134,.023],
      [.401,.217,.126,.02],[.435,.222,.112,.012],[.464,.212,.093,.006],
      [.484,.16,.08],[.497,.086,.074],[.502,.08,.071],[.506,.062,.057],
    ] : [
      [-.025,.15,.102],[.04,.14,.098],[.09,.129,.096],[.14,.117,.09],
      [.19,.124,.096],[.229,.139,.104,.005],[.26,.15,.12,.012],[.29,.157,.128,.014],
      [.312,.159,.127,.013],[.329,.162,.119,.011],[.35,.164,.102,.008],
      [.365,.17,.092,.004],[.39,.181,.081],[.409,.172,.072],[.425,.125,.062],[.441,.044,.042],
    ], !man);
    if (linen) dressFront(shape);
    super(shape, linen ? [material, linen, fabric(0x343443, .38), fabric(0x181625, .43)]
      : [material, skin, fabric(0x622039, .69)]);
    this.height = man ? MAN.torso : LADY.torso;
    // Match the pattern's shoulder seam to the anatomical shoulder.
    if (!man) shape.scale(1, this.height / .39, 1);
    this.rest = shape.getAttribute('position').clone();
    const uv = [];
    for (let i = 0; i < this.rest.count; i++) {
      const x = this.rest.getX(i), y = this.rest.getY(i), z = this.rest.getZ(i);
      uv.push(180 * (x + z * .6), 180 * (y + .28 * x));
    }
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (material instanceof THREE.MeshStandardMaterial) material.map = twill;
  }

  fit(s: Skeleton) {
    this.position.copy(s.pelvis);
    const left = s.lHip.clone().sub(s.rHip).normalize();
    const across = s.lShoulder.clone().sub(s.rShoulder).normalize();
    const lumbar = s.waist.clone().sub(s.pelvis);
    const ribs = s.chest.clone().sub(s.waist);
    const neck = s.neck.clone().sub(s.chest).normalize();
    const height = this.height;
    const base = lumbar.clone().divideScalar(WAIST_HEIGHT);
    const length = height - WAIST_HEIGHT;
    const vertices = this.geometry.getAttribute('position');
    const x = new THREE.Vector3(), z = new THREE.Vector3(), point = new THREE.Vector3();
    const centre = new THREE.Vector3(), tangent = new THREE.Vector3();
    // A cubic spine passes through the waist and shoulder joints. Its
    // tangents match the lower back and neck, including during sway.
    for (let i = 0; i < vertices.count; i++) {
      const y = this.rest.getY(i);
      if (i === 0 || y !== this.rest.getY(i - 1)) {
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
        x.copy(left).lerp(across, THREE.MathUtils.smoothstep(y, 0.04, height)).normalize();
        z.crossVectors(x, tangent).normalize();
      }
      point.copy(centre).addScaledVector(x, this.rest.getX(i)).addScaledVector(z, this.rest.getZ(i));
      vertices.setXYZ(i, point.x, point.y, point.z);
    }
    vertices.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

// Each ring drapes over both legs at its height. The free fabric trails
// an earlier pose on the timeline, so seeking and playback agree exactly.
const pleats = 128;
const rows = 28;
export class Overskirt extends THREE.Mesh<THREE.BufferGeometry, THREE.Material[]> {
  private readonly lining?: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;

  constructor(color: number, competition = false) {
    const g = new THREE.BufferGeometry();
    const indices = [];
    for (let r = 1; r <= rows; r++) {
      for (let i = 0; i < pleats; i++) {
        const a = r * pleats + i, b = r * pleats + (i + 1) % pleats;
        indices.push(a - pleats, a, b, a - pleats, b, b - pleats);
      }
    }
    g.setIndex(indices);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((rows + 1) * pleats * 3), 3));
    const silk = fabric(color, competition ? .52 : .75);
    silk.side = THREE.DoubleSide;
    const chiffon = silk.clone();
    chiffon.transparent = true;
    chiffon.opacity = competition ? .46 : .63;
    chiffon.depthWrite = false;
    const trim = fabric(competition ? 0x7a102a : 0x622039, .59);
    trim.side = THREE.DoubleSide;
    g.addGroup(0, 21 * pleats * 6, 0);
    g.addGroup(21 * pleats * 6, 6 * pleats * 6, 1);
    g.addGroup(27 * pleats * 6, pleats * 6, 2);
    super(g, [silk, chiffon, trim]);
    this.frustumCulled = false;
    if (competition) {
      const lining = g.clone();
      lining.clearGroups();
      lining.setDrawRange(0, 26 * pleats * 6);
      this.lining = new THREE.Mesh(lining, fabric(0x85112d, .72));
      this.lining.frustumCulled = false;
      this.add(this.lining);
    }
  }

  fit(s: Skeleton, previous: Skeleton, partner: Skeleton) {
    this.position.copy(s.pelvis);
    const pos = this.geometry.getAttribute('position');
    const lag = previous.pelvis.clone().sub(s.pelvis).setY(0).clampLength(0, .3);
    const axis = s.lHip.clone().sub(s.rHip).normalize();
    const past = previous.lHip.clone().sub(previous.rHip).normalize();
    const turn = Math.min(1, axis.distanceTo(past));
    const lining = this.lining?.geometry.getAttribute('position');
    const left = new THREE.Vector3(), right = new THREE.Vector3();
    const legAt = (out: THREE.Vector3, s: Skeleton, side: 'l' | 'r', y: number) => {
      const knee = s[`${side}Knee`];
      const a = y > knee.y ? s[`${side}Hip`] : knee;
      const b = y > knee.y ? knee : s[`${side}Ankle`];
      out.copy(a).lerp(b, THREE.MathUtils.clamp((a.y - y) / Math.max(.001, a.y - b.y), 0, 1)).sub(this.position);
    };
    const near = new THREE.Vector3(), far = new THREE.Vector3();

    const toward = s.pelvis.clone().sub(partner.pelvis).setY(0).normalize();
    const advance = (side: 'l' | 'r') => {
      const travel = partner[`${side}Knee`].clone().sub(partner[`${side}Hip`]);
      // His inside knee can already be under the gown before a long stride.
      const distance = partner[`${side}Knee`].clone().sub(s.pelvis).setY(0).length();
      return Math.max(1 - THREE.MathUtils.smoothstep(distance, .11, .21),
        THREE.MathUtils.smoothstep(travel.dot(toward), .21, .34));
    };
    const obstacles = [
      { point: near, side: 'r', weight: advance('r') },
      { point: far, side: 'l', weight: advance('l') },
    ] as const;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows, flare = t * t;
      const drop = Math.min(.724, s.pelvis.y * .74);
      const h = .09 - t * drop;
      legAt(left, s, 'l', s.pelvis.y + h);
      legAt(right, s, 'r', s.pelvis.y + h);
      for (const { point, side, weight } of obstacles) {
        // Allow for the top of the thigh when the knee is deeply flexed.
        const y = s.pelvis.y + h;
        const above = Math.max(0, y - partner[`${side}Knee`].y);
        legAt(point, partner, side, y - weight * Math.min(.09, above));
      }
      const centre = left.clone().lerp(right, .5).addScaledVector(lag, .42 * flare);
      const half = left.clone().sub(right).multiplyScalar(.5);
      const x = axis.clone().lerp(past, .76 * flare).normalize();
      const hip = THREE.MathUtils.smoothstep(t, 0, .32);
      const radius = .101 + hip * .016 + .17 * flare;
      const waist = 1 - THREE.MathUtils.smoothstep(t, 0, .15);
      centre.addScaledVector(s.waist.clone().sub(s.pelvis).setY(0), waist * h / WAIST_HEIGHT);
      const planes = obstacles.map(({ point: knee, weight }) => {
        // Project onto the line between her legs to allow for wide strides.
        const u = THREE.MathUtils.clamp(((knee.x - centre.x) * half.x + (knee.z - centre.z) * half.z)
          / Math.max(.001, half.lengthSq()), -1, 1);
        const nx = centre.x + u * half.x - knee.x, nz = centre.z + u * half.z - knee.z;
        const distance = Math.max(.001, Math.hypot(nx, nz));
        const influence = THREE.MathUtils.smoothstep(distance, .08, .195)
          * (1 - weight) * THREE.MathUtils.smoothstep(t, .59, .76);
        return { knee, nx: nx / distance, nz: nz / distance, influence };
      });
      for (let i = 0; i < pleats; i++) {
        const a = i * 2 * Math.PI / pleats;
        const dx = x.x * Math.sin(a) - x.z * Math.cos(a);
        const dz = x.z * Math.sin(a) + x.x * Math.cos(a);
        const fold = Math.cos(14 * a + Math.sin(5 * a) + .9 * t) + .35 * Math.sin(9 * a - t);
        const ruffle = THREE.MathUtils.smoothstep(t, .84, 1) * Math.sin(31*a + .7*Math.sin(7*a));
        const r = radius + flare * (.046 * fold + .088 * turn) + .012 * ruffle;
        const spread = (.43 + .4 * hip) * Math.tanh((dx * half.x + dz * half.z) / .064);
        const hem = flare * (.042 * Math.cos(a) + .017 * fold + .32 * (lag.x * dx + lag.z * dz));
        let px = centre.x + dx * r + half.x * spread;
        let pz = centre.z + dz * r + half.z * spread;
        // Where his knee passes between her legs the skirt drapes over
        // it. Blend out as it retreats so the hem can follow her turn.
        for (const { point: knee, weight } of obstacles) {
          const nx = centre.x - knee.x, nz = centre.z - knee.z;
          const push = Math.max(0, .13 - Math.hypot(px - knee.x, pz - knee.z)) / Math.max(.001, Math.hypot(nx, nz));
          const gap = (knee.x - px) * dx + (knee.z - pz) * dz + r + .018;
          const wrap = weight * THREE.MathUtils.smoothstep(t, .16, .59) * THREE.MathUtils.smoothstep(gap, -.045, .085);
          px = THREE.MathUtils.lerp(px + nx * push, knee.x + dx * (r + .018), wrap);
          pz = THREE.MathUtils.lerp(pz + nz * push, knee.z + dz * (r + .018), wrap);
        }
        // Above the knee the cloth can wrap both legs. At the hem press
        // the folds against the outer leg to keep them behind the shin.
        for (const { knee, nx, nz, influence } of planes) {
          const clearance = (px - knee.x) * nx + (pz - knee.z) * nz;
          const depth = Math.max(0, .16 - clearance);
          const push = influence * depth * depth / (depth + .048);
          px += nx * push;
          pz += nz * push;
        }
        const index = row * pleats + i;
        pos.setXYZ(index, px, h + hem + .011 * ruffle, pz);
        // A heavier inner layer follows the same leg constraints with smaller folds.
        const inset = .004 + flare * (.018 + .009 * fold);
        lining?.setXYZ(index, px - dx * inset, h + hem * .95, pz - dz * inset);
      }
    }
    if (lining && this.lining) {
      lining.needsUpdate = true;
      this.lining.geometry.computeVertexNormals();
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

export class Shoe extends THREE.Group {
  private readonly flat: number;

  constructor(man: boolean, material: THREE.Material) {
    super();
    const { foot, ankle } = man ? MAN : LADY;
    this.flat = Math.atan2(ankle - TOE_HEIGHT, foot);
    const sole = fabric(man ? 0x090b14 : 0x95613d);
    // Sections along the last from heel to toe. The sole follows the
    // instep and curves up at the toe for the roll onto the ball.
    const w = man ? 1 : .82;
    const last = [
      [-.048,.004,.004,.012],[-.043,.021,.012,.029],[-.029,.034,.018,.041],
      [.005,.039,.02,.043],[.036,.042,.019,.042],[.061,.041,.007,man ? .045 : .055],
      [.086,.042,man ? -.004 : -.021,man ? .055 : .078],[foot-.076,.046,.056-ankle,ankle-.003],
      [foot-.043,.047,.05-ankle,ankle],[foot-.012,.04,.046-ankle,ankle],
      [foot+.01,.03,.042-ankle,ankle-.003],[foot+.021,.016,.036-ankle,ankle-.01],
      [foot+.024,.001,.025-ankle,ankle-.021],
    ] as const;
    for (const bottom of [false, true]) {
      const sections = last.map(([z, width, top, base]): Ring => {
        const upper = bottom ? .008 - base : top;
        return [z, w * width, (base + upper) / 2, (base - upper) / 2];
      });
      this.add(new THREE.Mesh(loft(sections).rotateX(Math.PI / 2), bottom ? sole : material));
    }
    if (!man) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(.029, .004, 8, 40), material);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = .018;
      this.add(strap);
    }
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.033 * w, man ? 0.034 : 0.009, ankle - 0.035, 20), man ? sole : material);
    heel.position.set(0, -(ankle + 0.036) / 2, -0.009);
    heel.castShadow = true;
    this.add(heel);
  }

  fit(ankle: THREE.Vector3, toe: THREE.Vector3) {
    const d = toe.clone().sub(ankle);
    this.position.copy(ankle);
    this.rotation.set(Math.atan2(-d.y, Math.hypot(d.x, d.z)) - this.flat, Math.atan2(d.x, d.z), 0, 'YXZ');
  }
}
