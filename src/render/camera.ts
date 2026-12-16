import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Room } from '../model/routine';

export type CameraMode = 'follow' | 'free' | 'top' | 'judge' | 'manEye' | 'ladyEye';

export const CAMERA_MODES: { mode: CameraMode; label: string; key: string }[] = [
  { mode: 'follow', label: 'Follow', key: '1' },
  { mode: 'free', label: 'Free', key: '2' },
  { mode: 'top', label: 'Top-down', key: '3' },
  { mode: 'judge', label: 'Judge', key: '4' },
  { mode: 'manEye', label: "Man's eyes", key: '5' },
  { mode: 'ladyEye', label: "Lady's eyes", key: '6' },
];

export interface Subject {
  centre: THREE.Vector3;
  /** The man's facing, radians counter-clockwise from +x on the floor. */
  heading: number;
  manHead: THREE.Vector3;
  manLook: THREE.Vector3;
  ladyHead: THREE.Vector3;
  ladyLook: THREE.Vector3;
}

/**
 * Orbit controls plus presets. In follow mode the orbit target travels with
 * the couple, and the camera keeps the angle and distance the user chose.
 */
export class CameraRig {
  readonly controls: OrbitControls;
  mode: CameraMode = 'follow';
  private readonly lastCentre = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    private readonly room: Room,
  ) {
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 45;
    this.controls.screenSpacePanning = true;
  }

  setMode(mode: CameraMode, subject: Subject): void {
    this.mode = mode;
    const c = subject.centre;
    this.controls.enabled = mode !== 'manEye' && mode !== 'ladyEye';
    switch (mode) {
      case 'follow':
        this.controls.target.copy(c).setY(0.96);
        // From the man's left, slightly ahead: both partners in profile.
        const side = subject.heading + Math.PI / 2 - 0.16;
        this.camera.position.copy(c).add(new THREE.Vector3(Math.cos(side) * 3.22, 1.65, -Math.sin(side) * 3.22));
        break;
      case 'free':
        this.controls.target.copy(c).setY(1);
        break;
      case 'top':
        this.controls.target.set(0, 0, 0);
        this.camera.position.set(0, Math.max(this.room.width, this.room.depth) * 1.15, 0.01);
        break;
      case 'judge':
        this.controls.target.set(0, 0.8, 0);
        this.camera.position.set(this.room.width / 2 + 2.5, 3.2, this.room.depth / 2 + 2.5);
        break;
      default:
        break;
    }
    this.lastCentre.copy(c);
    this.controls.update();
  }

  update(subject: Subject): void {
    if (this.mode === 'follow') {
      const delta = subject.centre.clone().sub(this.lastCentre);
      this.camera.position.add(delta);
      this.controls.target.add(delta);
    } else if (this.mode === 'manEye' || this.mode === 'ladyEye') {
      const head = this.mode === 'manEye' ? subject.manHead : subject.ladyHead;
      const look = this.mode === 'manEye' ? subject.manLook : subject.ladyLook;
      // Just in front of the face, so the camera is not inside the head.
      const ahead = look.clone().sub(head).setY(0).normalize().multiplyScalar(0.14);
      this.camera.position.copy(head).add(ahead).add(new THREE.Vector3(0, 0.03, 0));
      this.camera.lookAt(look);
    }
    this.lastCentre.copy(subject.centre);
    if (this.controls.enabled) this.controls.update();
  }
}
