import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface Subject {
  centre: THREE.Vector3;
  /** The man's facing, radians counter-clockwise from +x on the floor. */
  heading: number;
}

/**
 * Orbit controls whose target travels with the couple, so the camera keeps
 * the angle and distance the user chose.
 */
export class CameraRig {
  readonly controls: OrbitControls;
  private readonly lastCentre = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
  ) {
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 45;
    this.controls.screenSpacePanning = true;
  }

  reset(subject: Subject): void {
    const c = subject.centre;
    this.controls.target.copy(c).setY(0.96);
    // Show the clasp and the supporting forearm on opposite sides.
    const side = subject.heading + 0.12;
    this.camera.position.copy(c).add(new THREE.Vector3(Math.cos(side) * 3.12, 1.32, -Math.sin(side) * 3.12));
    this.lastCentre.copy(c);
    this.controls.update();
  }

  update(subject: Subject): void {
    const delta = subject.centre.clone().sub(this.lastCentre);
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.lastCentre.copy(subject.centre);
    this.controls.update();
  }
}
