import { WAIST_HEIGHT, bodice, clavicleFrame, section, shoulderPoint, shoulderShare, torsoFrame, type Ring } from '../motion/torso';
import * as THREE from 'three';
import { FOREFOOT, HEEL_CAP, HEEL_OFFSET, LADY, MAN, TOE_HEIGHT, type Skeleton } from '../motion/pose';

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

export function loft(rings: Ring[], dress = false) {
  const n = 64;
  const vertices: number[] = [], triangles: number[][] = [[], [], []];
  rings.forEach((_, row) => {
    for (let i = 0; i < n; ++i) {
      const k = Math.min(i, n - i);
      const a = k * Math.PI / 32;
      const { width, depth, height, offset } = section(rings, row, a, dress);
      const x = (i > 32 ? -1 : 1) * Math.sin(a) * width;
      let front = offset + Math.cos(a) * depth;
      if (dress && Math.cos(a) > 0) {
        // Shape the fabric over the ribcage. The neckline bridges the
        // centre and the fullness tapers into the side seams.
        const band = Math.exp(-(((height - .276) / (height < .276 ? .052 : .067)) ** 2));
        const fullness = Math.exp(-(((x - .07) / .054) ** 2)) + Math.exp(-(((x + .07) / .054) ** 2));
        const bridge = Math.exp(-((x / .039) ** 2));
        front += band * (.036 * fullness - .009 * bridge) * THREE.MathUtils.smoothstep(Math.cos(a), 0, .65);
      }
      vertices.push(x, height, front);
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
    ] : bodice, !man);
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
    const frame = torsoFrame(s, this.height);
    const point = new THREE.Vector3(), cap = new THREE.Vector3();
    const left = clavicleFrame(new THREE.Matrix4(), s, 'l'), right = clavicleFrame(new THREE.Matrix4(), s, 'r');
    const vertices = this.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      const x = this.rest.getX(i), z = this.rest.getZ(i);
      const y = this.rest.getY(i);
      if (i === 0 || y !== this.rest.getY(i - 1)) {
        frame.at(y);
      }
      frame.point(point, x, z);
      const share = shoulderShare(x, y, this.height);
      if (share) {
        shoulderPoint(cap, x, y, z, this.height).applyMatrix4(x > 0 ? left : right).sub(s.pelvis);
        point.lerp(cap, share);
      }
      vertices.setXYZ(i, point.x, point.y, point.z);
    }
    vertices.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

// Each leg provides a contact point at the height of a skirt ring and
// a guide for the cloth hanging from the thigh. Let an advancing knee
// carry the fabric when it passes between the follower's legs.
function skirtLeg(body: Skeleton, side: 'l' | 'r', origin: THREE.Vector3, toward?: THREE.Vector3) {
  const { clamp, smoothstep } = THREE.MathUtils;
  const hip = body[`${side}Hip`].clone().sub(origin);
  const knee = body[`${side}Knee`].clone().sub(origin);
  const thigh = knee.clone().sub(hip);
  const shin = body[`${side}Ankle`].clone().sub(body[`${side}Knee`]);
  const inside = toward ? smoothstep(thigh.dot(toward), .12, .27) : 1;
  const outward = smoothstep(shin.x * knee.x + shin.z * knee.z, -.04, .04);
  const lift = (toward ? .105 : .065) * Math.hypot(thigh.x, thigh.z) / thigh.length();
  const guide = new THREE.Vector3(), contact = new THREE.Vector3();
  function fit(y: number) {
    const upper = Math.max(.001, -thigh.y), lower = Math.max(.001, -shin.y);
    contact.copy(hip).addScaledVector(thigh, clamp((hip.y - y) / upper, 0, 1))
      .addScaledVector(shin, clamp((knee.y - y) / lower, 0, 1));
    // Start easing over the top of an oblique thigh before reaching
    // its centreline. Hang vertically below a receding shin.
    guide.copy(hip).addScaledVector(thigh, clamp((hip.y - y + lift) / upper, 0, 1))
      .addScaledVector(shin, outward * clamp((knee.y - y + .022) / Math.max(.215, lower), 0, 1))
      .multiplyScalar(inside);
  }
  return { fit, contact, guide, inside };
}

type SkirtLeg = ReturnType<typeof skirtLeg>;

// Press the loose cloth away from an outside trouser leg, stopping
// before it reaches either of the follower's legs.
function contactPlane(leg: SkirtLeg, legs: SkirtLeg[]) {
  const p = leg.contact, a = legs[0]!.guide, b = legs[1]!.guide;
  const x = a.x - b.x, z = a.z - b.z;
  const u = THREE.MathUtils.clamp(((p.x - b.x) * x + (p.z - b.z) * z) / Math.max(.0001, x*x + z*z), 0, 1);
  const dx = p.x - b.x - x*u, dz = p.z - b.z - z*u;
  const d = Math.max(.001, Math.hypot(dx, dz));
  const nx = dx / d, nz = dz / d;
  const limit = Math.max(p.x*nx + p.z*nz - .11, ...legs.map(({ guide }) => guide.x*nx + guide.z*nz + .115));
  const strength = (1 - leg.inside) * THREE.MathUtils.smoothstep(d, .085, .215);
  return { nx, nz, limit, strength };
}

// Each ring drapes over both legs at its height. The free fabric trails
// an earlier pose on the timeline, so seeking and playback agree exactly.
const pleats = 128;
const rows = 28;
const opacity = Array.from({ length: rows + 1 }, (_, row) => {
  const { smoothstep } = THREE.MathUtils;
  return 1 - .18 * smoothstep(row, 1, 8)
    - .32 * smoothstep(row, 8, 18) - .20 * smoothstep(row, 21, 27);
});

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
    chiffon.opacity = competition ? 1 : .63;
    chiffon.depthWrite = false;
    const trim = fabric(competition ? 0x7a102a : 0x622039, .59);
    trim.side = THREE.DoubleSide;
    if (competition) {
      // Keep the waist dense and let the trouser silhouette show
      // through progressively as the skirt opens below the hips.
      const rgba = new Float32Array((rows + 1) * pleats * 4).fill(1);
      for (let row = 0; row <= rows; row++) {
        for (let i = 0; i < pleats; i++) rgba[(row * pleats + i) * 4 + 3] = opacity[row]!;
      }
      g.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
      for (const layer of [silk, chiffon, trim]) {
        layer.vertexColors = true;
        layer.transparent = true;
        layer.depthWrite = false;
        layer.side = THREE.FrontSide;
      }
    }
    g.addGroup(0, 21 * pleats * 6, 0);
    g.addGroup(21 * pleats * 6, 6 * pleats * 6, 1);
    g.addGroup(27 * pleats * 6, pleats * 6, 2);
    super(g, [silk, chiffon, trim]);
    this.frustumCulled = false;
    if (competition) {
      const lining = g.clone();
      lining.clearGroups();
      lining.setDrawRange(0, 26 * pleats * 6);
      const inner = fabric(0x85112d, .72);
      inner.transparent = true;
      inner.opacity = .17;
      inner.depthWrite = false;
      this.lining = new THREE.Mesh(lining, inner);
      this.lining.renderOrder = -1;
      this.lining.frustumCulled = false;
      this.add(this.lining);
    }
  }

  fit(s: Skeleton, previous: Skeleton, partner: Skeleton, hips?: THREE.Matrix4) {
    this.position.copy(s.pelvis);
    const pos = this.geometry.getAttribute('position');
    const lag = previous.pelvis.clone().sub(s.pelvis).setY(0).clampLength(0, .3);
    const { smoothstep, lerp } = THREE.MathUtils;
    const axis = s.lHip.clone().sub(s.rHip).normalize();
    const past = previous.lHip.clone().sub(previous.rHip).normalize();
    const twist = Math.atan2(axis.z * past.x - axis.x * past.z, axis.dot(past));
    const turn = Math.min(1, Math.abs(twist));
    const lining = this.lining?.geometry.getAttribute('position');
    const color = this.geometry.getAttribute('color');
    const waist = s.waist.clone().sub(s.pelvis);
    const stride = s.lAnkle.distanceTo(s.rAnkle);
    const tension = smoothstep(stride, .25, 1.05);
    const drop = Math.min(hips ? .88 : lining ? .79 : .69, s.pelvis.y - .13);
    const seam = new THREE.Vector3();
    const toward = s.pelvis.clone().sub(partner.pelvis).setY(0).normalize();

    const left = skirtLeg(s, 'l', s.pelvis);
    const right = skirtLeg(s, 'r', s.pelvis);
    const outer = [skirtLeg(partner, 'l', s.pelvis, toward), skirtLeg(partner, 'r', s.pelvis, toward)];
    const legs = [left, right, ...outer];
    const xs = new Float32Array(pleats + 1), zs = new Float32Array(pleats + 1);
    const lengths = new Float32Array(pleats + 1);
    for (let row = 0; row <= rows; row++) {
      const t = row / rows, flare = t * t;
      const h = .097 - t * drop;
      const hip = smoothstep(.097 - h, 0, .155);
      for (const leg of legs) leg.fit(h);
      const planes = outer.map(leg => contactPlane(leg, legs));
      // As in the film, drape the lower folds along his trousers. When
      // feet cross, leave enough space for both of her legs inside.
      const near = Math.min(left.contact.dot(toward), right.contact.dot(toward)) - .095;
      const far = Math.max(outer[0]!.contact.dot(toward), outer[1]!.contact.dot(toward)) + .12;
      const clearance = Math.min(near, far);
      const ease = smoothstep(t, .05, .65);
      const soften = hips ? .85 * smoothstep(row, 5, 12) * smoothstep(far - near, 0, .16) : 0;
      const swing = flare * ((hips ? .23 : .15) + .095 * turn) * (1 - .65 * tension);
      const room = hips ? .023 * (1 - smoothstep(t, .18, .45)) : 0;
      const width = .13 + .041 * hip + .038 * t + swing + room;
      const depth = .097 + .021 * hip + .062 * t + swing + room;
      const radius = .09 + .035 * ease + .064 * flare;
      const softness = .03 + .026 * t;
      const follow = (1 - hip) * h / WAIST_HEIGHT;
      const trail = flare * .32 * (1 - tension);
      const cx = waist.x * follow + lag.x * trail;
      const cz = waist.z * follow + lag.z * trail;
      for (let i = 0; i <= pleats; i++) {
        const a = i * 2 * Math.PI / pleats;
        const angle = a + .63 * twist * flare;
        const sin = Math.sin(angle), cos = Math.cos(angle);
        const dx = axis.x * sin - axis.z * cos;
        const dz = axis.z * sin + axis.x * cos;

        // Blend the outermost contacts in each direction. The free
        // skirt is an ellipse, with rounded extensions over each leg.
        const ex = width * sin, ez = depth * cos;
        const support = ex * sin + ez * cos;
        let px = axis.x * ex - axis.z * ez, pz = axis.z * ex + axis.x * ez;
        let sum = 1;
        for (const { guide: p } of legs) {
          const weight = hip * Math.exp((p.x * dx + p.z * dz + radius - support) / softness);
          px += weight * (p.x + dx * radius);
          pz += weight * (p.z + dz * radius);
          sum += weight;
        }
        xs[i] = cx + px / sum;
        zs[i] = cz + pz / sum;
        if (i) lengths[i] = lengths[i-1]! + Math.hypot(xs[i]! - xs[i-1]!, zs[i]! - zs[i-1]!);
      }

      // Space the folds by distance around the cloth. On an extended
      // step the sides take up much more fabric than the rounded ends.
      // Distribute changes in arc length around the whole ring so
      // a knee moving past the front seam can't drag all the folds.
      const step = lengths[pleats]! / pleats;
      let offset = 0;
      for (let i = 0; i < pleats; i++) offset += (lengths[i]! - i * step) / pleats;
      let j = 1;
      for (let i = 0; i < pleats; i++) {
        const distance = THREE.MathUtils.euclideanModulo(i * step + offset, lengths[pleats]!);
        if (distance < lengths[j-1]!) j = 1;
        while (lengths[j]! < distance) j++;
        const length = lengths[j]! - lengths[j-1]!;
        const u = (distance - lengths[j-1]!) / length;
        const angle = (j - 1 + u) * 2 * Math.PI / pleats + .63 * twist * flare;
        const dx = axis.x * Math.sin(angle) - axis.z * Math.cos(angle);
        const dz = axis.z * Math.sin(angle) + axis.x * Math.cos(angle);
        const a = i * 2 * Math.PI / pleats;
        const fold = Math.cos(10*a + .72*Math.sin(3*a) + .48*t) + .42*Math.sin(7*a - t) + .16*Math.cos(19*a + t);
        const ripple = smoothstep(t, .83, 1) * Math.sin(23*a + Math.sin(5*a));
        const billow = (.017 * ease + .03 * flare) * (1 - .27*tension) * fold + .005*ripple;
        let px = lerp(xs[j-1]!, xs[j]!, u) + dx * billow;
        let pz = lerp(zs[j-1]!, zs[j]!, u) + dz * billow;
        for (const { nx, nz, limit, strength } of planes) {
          const overlap = Math.max(0, px*nx + pz*nz - limit + .045);
          const push = strength * ease * overlap**2 / (overlap + .05);
          px -= nx * push;
          pz -= nz * push;
        }
        if (hips) {
          const overlap = clearance - px*toward.x - pz*toward.z;
          const push = ease * Math.log1p(Math.exp(32 * overlap)) / 32;
          px += toward.x * push;
          pz += toward.z * push;
        }
        const hem = flare * (.016 * Math.cos(a) + .011 * fold + .12 * (lag.x * dx + lag.z * dz)
          + .07 * turn + .19 * tension * (px * px + pz * pz));
        const index = row * pleats + i;
        // Tuck the first ring inside the fitted bodice in the rig's hip
        // frame. Ease back to gravity and the leg guides over the next rings.
        let py = h + hem;
        if (hips && row < 5) {
          const blend = smoothstep(row, 0, 5);
          seam.set((.112 + .022*row)*Math.sin(a), .128 - .035*row, (.078 + .018*row)*Math.cos(a))
            .applyMatrix4(hips).sub(s.pelvis);
          px = lerp(seam.x, px, blend);
          py = lerp(seam.y, py, blend);
          pz = lerp(seam.z, pz, blend);
        }
        // Where the legs interleave and there is no separating plane,
        // feather the intersection along the trouser surface.
        if (color && hips) {
          const l = outer[0]!.contact, r = outer[1]!.contact;
          const distanceSq = Math.min((l.x-px)**2 + (l.z-pz)**2, (r.x-px)**2 + (r.z-pz)**2);
          color.setW(index, opacity[row]! * (1 - soften * (1 - smoothstep(distanceSq, .011, .05))));
        }
        pos.setXYZ(index, px, py + .004 * ripple, pz);
        const inset = .004 + flare * (.019 + .009 * fold);
        lining?.setXYZ(index, px - dx * inset, py, pz - dz * inset);
      }
    }
    // Soften the bend as the fabric falls away from the knees.
    for (const surface of [pos, lining]) {
      if (!surface) continue;
      for (let pass = 0; pass < 5; pass++) {
        for (let i = pleats; i < rows * pleats; i++) {
          const prev = i - pleats, next = i + pleats;
          surface.setX(i, .5 * surface.getX(i) + .25 * (surface.getX(prev) + surface.getX(next)));
          surface.setZ(i, .5 * surface.getZ(i) + .25 * (surface.getZ(prev) + surface.getZ(next)));
        }
      }
    }
    if (color && hips) color.needsUpdate = true;
    if (lining && this.lining) {
      lining.needsUpdate = true;
      this.lining.geometry.computeVertexNormals();
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

/** Share of a shoe vertex, `z` ahead of the ankle, that follows the forefoot. */
const toeShare = (z: number, foot: number) => THREE.MathUtils.smoothstep(z, foot - FOREFOOT - .03, foot - FOREFOOT);

export class Shoe extends THREE.Group {
  private readonly flat: number;
  /** Vertices that follow the forefoot, unbent and measured from the ball. */
  private readonly front: { shape: THREE.BufferGeometry; i: number; share: number; y: number; z: number; ny: number; nz: number }[] = [];
  private readonly ball: THREE.Vector3;
  private flex = 0;

  constructor(man: boolean, material: THREE.Material) {
    super();
    const { foot, ankle, heelRadius } = man ? MAN : LADY;
    const ball = this.ball = new THREE.Vector3(0, TOE_HEIGHT - ankle, foot - FOREFOOT);
    this.flat = Math.atan2(ankle - TOE_HEIGHT, foot - FOREFOOT);
    const sole = fabric(man ? 0x090b14 : 0x95613d);
    // Sections along the last from heel to toe. The sole follows the
    // instep and curves up at the toe for the roll onto the ball.
    const w = man ? 1 : .82;
    const last = [
      [-.048,.004,.004,.012],[-.043,.021,.012,.029],[-.029,.034,.018,.041],
      [.005,.039,.02,.043],[.036,.042,.019,.042],[.061,.041,.007,man ? .045 : .055],
      [.086,.042,man ? -.004 : -.021,man ? .055 : .078],[foot-.076,.046,.056-ankle,ankle-.003],
      [foot-.054,.0468,.052-ankle,ankle-.001],[foot-.043,.047,.05-ankle,ankle],[foot-.032,.045,.049-ankle,ankle],[foot-.023,.0425,.048-ankle,ankle],[foot-.012,.04,.046-ankle,ankle],
      [foot+.01,.03,.042-ankle,ankle-.003],[foot+.021,.016,.036-ankle,ankle-.01],
      [foot+.024,.001,.025-ankle,ankle-.021],
    ] as const;
    for (const bottom of [false, true]) {
      const sections = last.map(([z, width, top, base]): Ring => {
        const upper = bottom ? .008 - base : top;
        return [z, w * width, (base + upper) / 2, (base - upper) / 2];
      });
      const mesh = new THREE.Mesh(loft(sections).rotateX(Math.PI / 2), bottom ? sole : material);
      const shape = mesh.geometry, position = shape.getAttribute('position'), normal = shape.getAttribute('normal');
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i) - ball.y, z = position.getZ(i) - ball.z;
        const share = toeShare(position.getZ(i), foot);
        if (share) this.front.push({ shape, i, share, y, z, ny: normal.getY(i), nz: normal.getZ(i) });
      }
      this.add(mesh);
    }
    if (!man) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(.029, .004, 8, 40), material);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = .018;
      this.add(strap);
    }
    const heelHeight = ankle - .035;
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.033 * w, heelRadius, heelHeight, 20), man ? sole : material);
    heel.position.set(0, heelHeight / 2 - ankle - HEEL_CAP, -HEEL_OFFSET);
    heel.castShadow = true;
    this.add(heel);
  }

  fit(ankle: THREE.Vector3, ball: THREE.Vector3, toe: THREE.Vector3) {
    const d = ball.clone().sub(ankle);
    this.position.copy(ankle);
    const pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z)) - this.flat;
    this.rotation.set(pitch, Math.atan2(d.x, d.z), 0, 'YXZ');
    const front = toe.clone().sub(ball);
    this.bend(Math.atan2(-front.y, Math.hypot(front.x, front.z)) - pitch);
  }

  /** Turns the forefoot about the ball, blending across the crease. */
  private bend(flex: number) {
    if (Math.abs(flex - this.flex) < 1e-5) return;
    this.flex = flex;
    const { y: ballY, z: ballZ } = this.ball;
    const cos = Math.cos(flex), sin = Math.sin(flex);
    const { lerp } = THREE.MathUtils;
    for (const { shape, i, share, y, z, ny, nz } of this.front) {
      const position = shape.getAttribute('position'), normal = shape.getAttribute('normal');
      position.setY(i, ballY + lerp(y, y * cos - z * sin, share));
      position.setZ(i, ballZ + lerp(z, y * sin + z * cos, share));
      const c = Math.cos(flex * share), n = Math.sin(flex * share);
      normal.setY(i, ny * c - nz * n);
      normal.setZ(i, ny * n + nz * c);
      position.needsUpdate = normal.needsUpdate = true;
    }
  }
}
