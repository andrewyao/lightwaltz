import { expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { LESSONS, lessonRoutine } from '../data/lessons';
import { routineTimeline } from '../model/routine';
import { buildTimeline } from '../motion/choreography';
import { coupleFrame, dancerView, poseCouple, toWorld } from '../motion/pose';
import type { Role } from '../model/types';
import { CameraRig, type Subject } from './camera';

const tl = buildTimeline([{ figureId: 'naturalTurn', adjust: 0 }], { pos: { x: 0, y: 0 }, heading: -Math.PI / 4 });

function subjectAt(beat: number, role: Role): Subject {
  const pose = poseCouple(tl, beat)!;
  return { ...coupleFrame(pose), dancer: dancerView(pose, role) };
}

function setup() {
  const dom = Object.assign(new EventTarget(), {
    style: {}, setPointerCapture() {}, releasePointerCapture() {}, clientWidth: 800, clientHeight: 600,
    ownerDocument: new EventTarget(), getRootNode: () => new EventTarget(),
  });
  const camera = new PerspectiveCamera(45, 4 / 3);
  const rig = new CameraRig(camera, dom as unknown as HTMLElement);
  const pointer = (type: string, clientX: number, clientY: number) =>
    dom.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', button: 0, clientX, clientY, pageX: clientX, pageY: clientY }));
  const drag = (x: number, y: number) => {
    pointer('pointerdown', 0, 0);
    pointer('pointermove', x, y);
    pointer('pointerup', x, y);
  };
  return { rig, camera, drag };
}

const ahead = (s: Subject) => new Vector3(Math.cos(s.dancer.heading), 0, -Math.sin(s.dancer.heading));
const right = (c: PerspectiveCamera) => new Vector3(1, 0, 0).applyQuaternion(c.quaternion);

it('follows behind either dancer through a full turn, seeing left as left', () => {
  for (const role of ['leader', 'follower'] as const) {
    const { rig, camera } = setup();
    rig.reset(subjectAt(0, role), 'follow');
    for (let beat = 0; beat < tl.beats; beat += 1 / 60) {
      const s = subjectAt(beat, role);
      rig.update(s, 1 / 45, true);
      const offset = camera.position.clone().sub(s.dancer.floor).setY(0).normalize();
      expect(offset.dot(ahead(s)), `${role} at ${beat}`).toBeLessThan(-0.9);
      const dancersRight = ahead(s).cross(new Vector3(0, 1, 0));
      expect(right(camera).dot(dancersRight)).toBeGreaterThan(0.9);
    }
  }
});

it('shows the dancer and the next footprint in the follow view, also on backward steps', () => {
  const routine = routineTimeline(lessonRoutine(LESSONS.at(-1)!, 0));
  for (const aspect of [1.18, 0.95]) {
    for (const role of ['leader', 'follower'] as const) {
      const { rig, camera } = setup();
      camera.aspect = aspect;
      for (const e of routine.events) {
        const pose = poseCouple(routine, e.t0)!;
        const s = { ...coupleFrame(pose), dancer: dancerView(pose, role) };
        rig.reset(s, 'follow');
        camera.updateMatrixWorld();
        const body = role === 'leader' ? pose.man : pose.lady;
        const print = toWorld((role === 'leader' ? e.man : e.lady).footTo);
        for (const point of [print, body.head, body.lToe, body.rToe]) {
          const seen = point.clone().project(camera);
          expect(Math.max(Math.abs(seen.x), Math.abs(seen.y)), `${role} ${e.figureId} ${e.stepIndex}`).toBeLessThan(0.97);
        }
      }
    }
  }
});

it('keeps a level horizon in first person, also while looking around', () => {
  const { rig, camera, drag } = setup();
  for (const role of ['leader', 'follower'] as const) {
    rig.reset(subjectAt(0, role), 'firstPerson');
    drag(90, -40);
    for (let beat = 0; beat < tl.beats; beat += 0.1) {
      rig.update(subjectAt(beat, role), 1 / 30, true);
      expect(right(camera).y).toBeCloseTo(0, 6);
    }
  }
});

it('faces the body direction, looks around on drag, and faces forward again', () => {
  const { rig, camera, drag } = setup();
  const s = subjectAt(2, 'follower');
  const yawOff = () => {
    const d = camera.getWorldDirection(new Vector3()).setY(0).normalize();
    return Math.atan2(ahead(s).clone().cross(d).y, ahead(s).dot(d));
  };
  rig.reset(s, 'firstPerson');
  expect(yawOff()).toBeCloseTo(0, 6);
  drag(100, 0);
  expect(rig.update(s, 1 / 60, false)).toBe(true);
  expect(yawOff()).toBeGreaterThan(0.3);
  drag(0, 5000);
  rig.update(s, 1 / 60, false);
  expect(camera.getWorldDirection(new Vector3()).y).toBeLessThan(0.7);
  rig.faceForward();
  rig.update(s, 1 / 60, false);
  expect(yawOff()).toBeCloseTo(0, 6);
  expect(rig.update(s, 1 / 60, false)).toBe(false);
});

it('snaps to a seek, and eases to rest after playback', () => {
  const { rig, camera } = setup();
  const other = setup();
  rig.reset(subjectAt(0, 'leader'), 'follow');
  rig.update(subjectAt(4.2, 'leader'), 1 / 60, false);
  other.rig.reset(subjectAt(4.2, 'leader'), 'follow');
  expect(camera.position.distanceTo(other.camera.position)).toBeLessThan(1e-6);

  rig.update(subjectAt(4.3, 'leader'), 1 / 60, true);
  const lagging = camera.position.clone();
  other.rig.reset(subjectAt(4.3, 'leader'), 'follow');
  const gap = lagging.distanceTo(other.camera.position);
  expect(gap).toBeGreaterThan(0.01);
  rig.update(subjectAt(4.3, 'leader'), 1 / 60, false);
  expect(camera.position.distanceTo(other.camera.position)).toBeGreaterThan(gap / 2);
  for (let i = 0; i < 200; i++) rig.update(subjectAt(4.3, 'leader'), 1 / 60, false);
  expect(camera.position.distanceTo(other.camera.position)).toBeLessThan(1e-3);
});

it('puts back an orbited camera, even after a drag left momentum behind', () => {
  const { rig, camera } = setup();
  const s = subjectAt(1, 'leader');
  rig.reset(s, 'orbit');
  camera.position.add(new Vector3(0.7, 0.4, -0.9));
  rig.controls.target.add(new Vector3(0.1, 0.05, 0));
  rig.update(s, 1 / 60, false);
  const saved = rig.save();
  rig.reset(subjectAt(3, 'follower'), 'firstPerson');
  rig.update(subjectAt(4, 'follower'), 1 / 60, true);
  rig.restore(saved);
  rig.update(s, 1 / 60, false);
  expect(camera.position.distanceTo(saved.position)).toBeLessThan(1e-9);
  expect(rig.controls.target.distanceTo(saved.target)).toBeLessThan(1e-9);
  expect(camera.fov).toBe(45);
  expect(rig.controls.enabled).toBe(true);
});
