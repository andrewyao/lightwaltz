import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { eyeFov, type View } from './eyes';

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

  private demo = false;
  private aspect = 1;

  private distance(aspect = this.camera.aspect) {
    return this.demo ? Math.max(5.3, 4.5 / aspect) : 3.12;
  }

  reset(subject: Subject, demo = false): void {
    this.controls.enabled = true;
    this.camera.up.set(0, 1, 0);
    this.demo = demo;
    this.aspect = this.camera.aspect;
    this.camera.fov = demo ? 27 : 45;
    this.camera.updateProjectionMatrix();
    const c = subject.centre;
    this.controls.target.copy(c).setY(0.96);
    // Show the clasp and the supporting forearm on opposite sides.
    const side = subject.heading + (demo ? Math.PI / 2 : .12);
    const distance = this.distance();
    this.camera.position.copy(c).add(new THREE.Vector3(Math.cos(side) * distance, 1.32, -Math.sin(side) * distance));
    this.lastCentre.copy(c);
    this.controls.update();
  }

  /** Looks through a dancer's eyes. Call `reset` to hand back to the orbit controls. */
  lookThrough(view: View): void {
    this.controls.enabled = false;
    this.camera.fov = eyeFov(this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(view.position);
    this.camera.up.copy(view.up);
    this.camera.lookAt(view.target);
  }

  update(subject: Subject, dt: number): void {
    if (this.demo && this.aspect !== this.camera.aspect) {
      const previous = this.distance(this.aspect);
      const target = this.controls.target;
      this.camera.position.sub(target).multiplyScalar(this.distance() / previous).add(target);
      this.aspect = this.camera.aspect;
    }
    const delta = subject.centre.clone().sub(this.lastCentre);
    // Only filter small movements during playback. Snap to seeks and routine changes.
    if (this.demo && dt && delta.lengthSq() < .25) delta.multiplyScalar(1 - Math.exp(-11 * dt));
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.lastCentre.add(delta);
    this.controls.update();
  }
}
