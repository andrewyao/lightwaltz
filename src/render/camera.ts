import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { wrapAngle } from '../motion/geometry';
import type { DancerView } from '../motion/pose';

export type CameraMode = 'orbit' | 'demo' | 'follow' | 'firstPerson';

export interface Subject {
  centre: THREE.Vector3;
  /** The man's facing, radians counter-clockwise from +x on the floor. */
  heading: number;
  /** The dancer the follow and first-person cameras belong to. */
  dancer: DancerView;
}

export interface SavedCamera {
  mode: CameraMode;
  aspect: number;
  fov: number;
  position: THREE.Vector3;
  target: THREE.Vector3;
  lastCentre: THREE.Vector3;
}

const forward = (heading: number) => new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

/** First person looks a little below the horizon, to show the floor ahead. */
const FLOOR_TILT = -0.3;
const PITCH_LIMIT = { min: -1.2, max: 0.7 };
const LOOK_SPEED = 0.005;

/**
 * Orbit controls whose target travels with the couple, so the camera keeps
 * the angle and distance the user chose. The follow and first-person modes
 * belong to one dancer and turn with that dancer instead.
 */
export class CameraRig {
  readonly controls: OrbitControls;
  private readonly lastCentre = new THREE.Vector3();
  private mode: CameraMode = 'orbit';
  private aspect = 1;
  /** Where the dancer was last, and where the smoothed camera thinks they are. */
  private goal = { position: new THREE.Vector3(), heading: 0 };
  private seen = { position: new THREE.Vector3(), heading: 0 };
  private readonly look = { yaw: 0, pitch: 0 };
  private looking?: AbortController;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 45;
    this.controls.screenSpacePanning = true;
  }

  private get onDancer(): boolean {
    return this.mode === 'follow' || this.mode === 'firstPerson';
  }

  private setMode(mode: CameraMode): void {
    // Spend any leftover damping now, or it would move the next camera.
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
    this.mode = mode;
    this.controls.enabled = !this.onDancer;
    this.looking?.abort();
    this.looking = undefined;
    this.faceForward();
    if (mode === 'firstPerson') this.looking = this.lookAround();
  }

  private lookAround(): AbortController {
    const abort = new AbortController();
    const options = { signal: abort.signal };
    let last: { id: number; x: number; y: number } | undefined;
    this.dom.addEventListener('pointerdown', (e) => {
      if (last) return;
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.dom.setPointerCapture(e.pointerId);
    }, options);
    this.dom.addEventListener('pointermove', (e) => {
      if (last?.id !== e.pointerId) return;
      this.look.yaw += (e.clientX - last.x) * LOOK_SPEED;
      this.look.pitch = THREE.MathUtils.clamp(
        this.look.pitch + (e.clientY - last.y) * LOOK_SPEED, PITCH_LIMIT.min - FLOOR_TILT, PITCH_LIMIT.max - FLOOR_TILT);
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }, options);
    const release = (e: PointerEvent) => {
      if (last?.id === e.pointerId) last = undefined;
    };
    this.dom.addEventListener('pointerup', release, options);
    this.dom.addEventListener('pointercancel', release, options);
    return abort;
  }

  /** Undo any looking around. */
  faceForward(): void {
    this.look.yaw = this.look.pitch = 0;
  }

  private distance(aspect = this.camera.aspect) {
    return this.mode === 'demo' ? Math.max(5.3, 4.5 / aspect) : 3.12;
  }

  reset(subject: Subject, mode: CameraMode): void {
    this.setMode(mode);
    if (this.onDancer) {
      this.goal = this.seen = this.dancerGoal(subject);
      this.place();
      return;
    }
    const demo = mode === 'demo';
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

  save(): SavedCamera {
    return {
      mode: this.mode,
      aspect: this.aspect,
      fov: this.camera.fov,
      position: this.camera.position.clone(),
      target: this.controls.target.clone(),
      lastCentre: this.lastCentre.clone(),
    };
  }

  restore(saved: SavedCamera): void {
    this.setMode(saved.mode);
    this.aspect = saved.aspect;
    this.camera.fov = saved.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(saved.position);
    this.controls.target.copy(saved.target);
    this.lastCentre.copy(saved.lastCentre);
    this.controls.update();
  }

  /** `playing` filters the movement. Otherwise a change of subject is a seek and snaps. Returns whether a dancer's camera moved. */
  update(subject: Subject, dt: number, playing: boolean): boolean {
    if (this.onDancer) return this.track(subject, dt, playing);
    if (this.mode === 'demo' && this.aspect !== this.camera.aspect) {
      const previous = this.distance(this.aspect);
      const target = this.controls.target;
      this.camera.position.sub(target).multiplyScalar(this.distance() / previous).add(target);
      this.aspect = this.camera.aspect;
    }
    const delta = subject.centre.clone().sub(this.lastCentre);
    // Only filter small movements during playback. Snap to seeks and routine changes.
    if (this.mode === 'demo' && playing && delta.lengthSq() < .25) delta.multiplyScalar(1 - Math.exp(-11 * dt));
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.lastCentre.add(delta);
    this.controls.update();
    return false;
  }

  private dancerGoal({ dancer }: Subject) {
    return { position: (this.mode === 'follow' ? dancer.floor : dancer.head).clone(), heading: dancer.heading };
  }

  private track(subject: Subject, dt: number, playing: boolean): boolean {
    const goal = this.dancerGoal(subject);
    const moved = goal.heading !== this.goal.heading || !goal.position.equals(this.goal.position);
    this.goal = goal;
    const turn = wrapAngle(goal.heading - this.seen.heading);
    const jump = goal.position.distanceTo(this.seen.position) > .7 || Math.abs(turn) > 1;
    // Once playback stops the goal rests, and the camera eases the last few centimetres.
    const arrived = goal.position.distanceTo(this.seen.position) < 1e-4 && Math.abs(turn) < 1e-4;
    if (jump || arrived || (moved && !playing)) this.seen = goal;
    else {
      const k = 1 - Math.exp(-7 * dt);
      this.seen = {
        position: this.seen.position.clone().lerp(goal.position, k),
        heading: this.seen.heading + turn * k,
      };
    }
    return this.place();
  }

  private place(): boolean {
    const { camera, seen } = this;
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    const ahead = forward(seen.heading);
    const portrait = camera.aspect < 1;
    if (this.mode === 'follow') {
      // A little above and to the dancer's free side, so the floor ahead shows past the body.
      // Far enough back to keep a backward step in frame.
      const distance = Math.max(4.2, 3.3 / camera.aspect);
      const left = new THREE.Vector3(0, 1, 0).cross(ahead);
      camera.fov = 45;
      camera.position.copy(seen.position).addScaledVector(ahead, -distance).addScaledVector(left, .6).setY(2.4);
      camera.lookAt(seen.position.clone().addScaledVector(ahead, .3).addScaledVector(left, .2).setY(.6));
    } else {
      camera.fov = portrait ? 78 : 62;
      // Just in front of the face, clear of the neck and collar.
      camera.position.copy(seen.position).addScaledVector(ahead, .1);
      camera.quaternion.setFromEuler(new THREE.Euler(
        FLOOR_TILT + this.look.pitch, seen.heading + this.look.yaw - Math.PI / 2, 0, 'YXZ'));
    }
    if (camera.fov !== from.fov) camera.updateProjectionMatrix();
    return camera.fov !== from.fov || !camera.position.equals(from.position) || !camera.quaternion.equals(from.quaternion);
  }
}
