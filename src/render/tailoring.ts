import * as THREE from 'three';
import { LADY, MAN, TOE_HEIGHT, type Skeleton } from '../motion/pose';

export const fabric = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
const sphere = new THREE.SphereGeometry(1, 24, 16);
const up = new THREE.Vector3(0, 1, 0);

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

// Sew successive elliptical sections together. Share the seam vertices
// so that even the translucent pleats have continuous lighting.
export function loft(rings: Ring[], folds = false) {
  const n = folds ? 96 : 32;
  const vertices: number[] = [];
  const triangles: number[] = [];
  rings.forEach(([y, w, d, z = 0], row) => {
    for (let i = 0; i < n; ++i) {
      const a = 2 * Math.PI * i / n;
      const flare = Math.max(0, -y / 0.31);
      const ripple = folds ? flare * Math.cos(12 * a + 1.2 * flare) : 0;
      const hem = folds ? flare * (0.057 * Math.cos(a) + 0.012 * ripple) : 0;
      vertices.push(Math.sin(a) * (w + ripple * 0.02), y + hem, z + Math.cos(a) * (d + ripple * 0.02));
      if (row > 0) {
        const j = row * n + i;
        const k = row * n + ((i + 1) % n);
        triangles.push(j - n, k - n, j, j, k - n, k);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

/** A single fitted jacket or bodice, twisted from waist to shoulder. */
export class Bodice extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  private readonly rest: THREE.BufferAttribute;

  constructor(man: boolean, material: THREE.Material) {
    const shape = loft(man ? [
      [-0.045, 0.16, 0.102], [0.03, 0.174, 0.115], [0.15, 0.145, 0.099],
      [0.24, 0.164, 0.113], [0.34, 0.201, 0.131, 0.01], [0.42, 0.218, 0.112],
      [0.465, 0.213, 0.081], [0.482, 0.163, 0.069], [0.50, 0.045, 0.043],
    ] : [
      [0.03, 0.146, 0.096], [0.112, 0.117, 0.085], [0.19, 0.125, 0.093],
      [0.28, 0.157, 0.129, 0.015], [0.33, 0.161, 0.115, 0.012],
      [0.39, 0.183, 0.074], [0.421, 0.137, 0.054], [0.438, 0.035, 0.034],
    ]);
    super(shape, material);
    this.rest = shape.getAttribute('position').clone();
    this.castShadow = true;
  }

  fit(s: Skeleton) {
    this.position.copy(s.pelvis);
    const left = s.lHip.clone().sub(s.rHip).normalize();
    const across = s.lShoulder.clone().sub(s.rShoulder).normalize();
    const spine = s.chest.clone().sub(s.pelvis);
    const height = spine.length();
    spine.normalize();
    const vertices = this.geometry.getAttribute('position');
    const x = new THREE.Vector3(), z = new THREE.Vector3(), point = new THREE.Vector3();
    for (let i = 0; i < vertices.count; i++) {
      const y = this.rest.getY(i);
      if (i === 0 || y !== this.rest.getY(i - 1)) {
        x.copy(left).lerp(across, THREE.MathUtils.smoothstep(y, 0.04, height)).normalize();
        z.crossVectors(x, spine).normalize();
      }
      point.copy(spine).multiplyScalar(y).addScaledVector(x, this.rest.getX(i)).addScaledVector(z, this.rest.getZ(i));
      vertices.setXYZ(i, point.x, point.y, point.z);
    }
    vertices.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

export class Overskirt extends THREE.Group {
  constructor(color: number) {
    super();
    const sheer = new THREE.MeshStandardMaterial({
      color, transparent: true, opacity: 0.27, depthWrite: false, side: THREE.DoubleSide, roughness: 0.52,
    });
    const skirt = new THREE.Mesh(loft([
      [-0.31, 0.298, 0.24], [-0.24, 0.263, 0.22], [-0.14, 0.216, 0.174],
      [-0.06, 0.202, 0.158], [0, 0.189, 0.14], [0.06, 0.177, 0.134], [0.108, 0.126, 0.094],
    ], true), sheer);
    const trim = sheer.clone();
    trim.opacity = 0.58;
    this.add(skirt, new THREE.Mesh(loft([[-0.314, 0.3, 0.241], [-0.306, 0.296, 0.239]], true), trim));
  }

  fit(s: Skeleton) {
    this.position.copy(s.pelvis);
    // Driven by the thighs, so the drape is identical in playback and scrubbing.
    const swing = s.lKnee.clone().lerp(s.rKnee, 0.5).sub(s.pelvis).setY(0).multiplyScalar(-1.2);
    const left = s.lHip.clone().sub(s.rHip).normalize();
    const vertical = swing.add(up).normalize();
    orient(this, left, vertical);
  }
}

export class Shoe extends THREE.Group {
  private readonly flat: number;

  constructor(man: boolean, material: THREE.Material) {
    super();
    const { foot, ankle } = man ? MAN : LADY;
    this.flat = Math.atan2(ankle - TOE_HEIGHT, foot);
    const sole = fabric(man ? 0x090b14 : 0x95613d);
    const w = man ? 1 : 0.8;
    oval(this, material, 0, -0.024, 0.012, 0.042 * w, 0.039, 0.06);
    oval(this, material, 0, -ankle / 2, foot * 0.44, 0.042 * w, 0.033, foot * 0.55).rotation.x = man ? 0.25 : 0.4;
    oval(this, material, 0, 0.027 - ankle, foot - 0.043, 0.046 * w, 0.027, 0.076);
    oval(this, sole, 0, 0.008 - ankle, foot - 0.045, 0.045 * w, 0.008, 0.071);
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.033 * w, man ? 0.034 : 0.011, ankle - 0.036, 20), man ? sole : material);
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
