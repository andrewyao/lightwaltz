import * as THREE from 'three';
import type { Skeleton } from '../motion/pose';
import { fabric } from './tailoring';

const up = new THREE.Vector3(0, 1, 0);
const rows = 18, columns = 10;

// Keep the loose ends outside the nearest body or trouser surface.
function capsule(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const span = b.clone().sub(a);
  const delta = new THREE.Vector3();
  return (point: THREE.Vector3) => {
    delta.copy(point).sub(a);
    const t = THREE.MathUtils.clamp(delta.dot(span) / span.lengthSq(), 0, 1);
    delta.addScaledVector(span, -t);
    const d = delta.length();
    if (d < radius && d > 0) point.addScaledVector(delta, radius / d - 1);
  };
}

/** Open panels based on the film's coattails and wrist floats. Sample lag
 * from the same earlier beat as the skirt, independent of playback order. */
export class Panels extends THREE.Group {
  private readonly panels: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];

  constructor(private readonly tails: boolean) {
    super();
    const material = tails ? fabric(0x181d2a, .55) : fabric(0xc91237, .48);
    material.side = THREE.DoubleSide;
    if (!tails) {
      material.transparent = true;
      material.depthWrite = false;
      material.opacity = .36;
      material.forceSinglePass = true;
    }
    const triangles = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const a = r * (columns + 1) + c, b = a + columns + 1;
        triangles.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    for (let i = 0; i < 2; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((rows + 1) * (columns + 1) * 3), 3));
      g.setIndex(triangles);
      const panel = new THREE.Mesh(g, material);
      panel.frustumCulled = false;
      panel.castShadow = panel.receiveShadow = tails;
      this.panels.push(panel);
      this.add(panel);
    }
  }

  fit(s: Skeleton, past: Skeleton, partner: Skeleton) {
    const obstacles = [s, partner].flatMap(body => this.tails
      ? (['l', 'r'] as const).map(side => capsule(body[`${side}Hip`], body[`${side}Knee`], .113))
      : [capsule(body.pelvis, body.chest, .19)]);
    const left = s.lHip.clone().sub(s.rHip).normalize();
    const back = up.clone().cross(left);
    const turn = up.clone().cross(past.lHip.clone().sub(past.rHip)).normalize().sub(back);
    const point = new THREE.Vector3();
    for (const [i, side] of (['l', 'r'] as const).entries()) {
      const panel = this.panels[i]!;
      const position = panel.geometry.getAttribute('position');
      const wrist = s[`${side}Wrist`];
      const arm = s[`${side}Elbow`].clone().sub(wrist);
      const edge = arm.clone().cross(up).normalize();
      const lag = this.tails ? past.pelvis.clone().sub(s.pelvis) : past[`${side}Wrist`].clone().sub(wrist);
      lag.addScaledVector(turn, this.tails ? .21 : .26).clampLength(0, this.tails ? .24 : .43);
      panel.position.copy(this.tails ? s.pelvis : wrist);
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        for (let c = 0; c <= columns; c++) {
          const w = 2 * c / columns - 1;
          if (this.tails) {
            const x = .074 + .027*t + w*(.073 + .008*t);
            const depth = .128 * Math.sqrt(Math.max(0, 1 - (x/.19)**2));
            point.copy(s.pelvis).addScaledVector(left, side === 'l' ? x : -x)
              .addScaledVector(back, depth + t*(.136 + .017*Math.sin(w*5 + t*3)))
              .addScaledVector(up, .05 - .52*t + .03*w*w*t);
          } else {
            point.copy(wrist).addScaledVector(arm, .07 + .82*t)
              .addScaledVector(back, t*.25 + (.006 + .019*t)*Math.sin(w*4 + t*6))
              .addScaledVector(edge, w*(.02 + .108*t))
              .addScaledVector(up, -.79*t + .058*w*t);
          }
          point.addScaledVector(lag, t*t*(this.tails ? .53 : .78));
          if (r) for (const push of obstacles) push(point);
          point.sub(panel.position);
          position.setXYZ(r * (columns + 1) + c, point.x, point.y, point.z);
        }
      }
      position.needsUpdate = true;
      panel.geometry.computeVertexNormals();
    }
  }
}
