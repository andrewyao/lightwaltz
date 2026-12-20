import * as THREE from 'three';
import type { Room } from '../model/routine';
import type { Role } from '../model/types';
import type { Timeline } from '../motion/choreography';
import { toWorld } from '../motion/pose';
import { ballroom } from './ballroom';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  footprints: THREE.Group;
  /** A bright line-of-dance arrow for learners. Points along +x when unrotated. */
  guide: THREE.Object3D;
  resize: () => void;
  lightAt: (centre: THREE.Vector3) => void;
}

function arrowGeometry(): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.45, 0);
  shape.lineTo(-0.25, 0.22);
  shape.lineTo(-0.1, 0);
  shape.lineTo(-0.25, -0.22);
  shape.closePath();
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** Arrows along each wall pointing in the line of dance. */
function lodArrows(room: Room): THREE.Group {
  const group = new THREE.Group();
  const geo = arrowGeometry();
  const mat = new THREE.MeshBasicMaterial({ color: 0xf3d9a4, transparent: true, opacity: 0.24 });
  const inset = 0.45;
  const sides: { from: [number, number]; to: [number, number]; angle: number }[] = [
    { from: [-room.width / 2, -room.depth / 2 + inset], to: [room.width / 2, -room.depth / 2 + inset], angle: 0 },
    { from: [room.width / 2 - inset, -room.depth / 2], to: [room.width / 2 - inset, room.depth / 2], angle: Math.PI / 2 },
    { from: [room.width / 2, room.depth / 2 - inset], to: [-room.width / 2, room.depth / 2 - inset], angle: Math.PI },
    { from: [-room.width / 2 + inset, room.depth / 2], to: [-room.width / 2 + inset, -room.depth / 2], angle: -Math.PI / 2 },
  ];
  for (const s of sides) {
    for (let k = 1; k < 6; k++) {
      const t = k / 6;
      const m = new THREE.Mesh(geo, mat);
      const p = toWorld({ x: s.from[0] + (s.to[0] - s.from[0]) * t, y: s.from[1] + (s.to[1] - s.from[1]) * t }, 0.004);
      m.position.copy(p);
      m.rotation.y = s.angle;
      group.add(m);
    }
  }
  return group;
}

export function createStage(container: HTMLElement, room: Room): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14101a);
  scene.fog = new THREE.Fog(0x252235, 6, 58);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);

  scene.add(new THREE.HemisphereLight(0xfff3eb, 0xd2b1b7, 1.52));
  const key = new THREE.DirectionalLight(0xffeddc, 2.18);
  const lightAt = (centre: THREE.Vector3) => {
    key.target.position.copy(centre);
    key.position.set(5, 9, 4).add(centre);
  };
  scene.add(key.target);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -2.8;
  sc.right = sc.top = 2.8;
  sc.near = 1;
  sc.far = 20;
  sc.updateProjectionMatrix();
  key.shadow.bias = -0.00015;
  key.shadow.normalBias = 0.005;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffdfbc, 2.15);
  rim.position.set(-5, 3, -8);
  const fill = new THREE.DirectionalLight(0xb2cbff, 1.15);
  fill.position.set(-7, 4, 6);
  const hall = ballroom(room);
  scene.add(rim, fill, hall);

  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(room.width, 0.001, room.depth)),
    new THREE.LineBasicMaterial({ color: 0xf3d9a4, transparent: true, opacity: 0.6 }),
  );
  border.position.y = 0.003;
  scene.add(border);
  scene.add(lodArrows(room));

  const footprints = new THREE.Group();
  scene.add(footprints);

  const guide = new THREE.Mesh(arrowGeometry(), new THREE.MeshBasicMaterial({ color: 0xffcf4a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, fog: false }));
  guide.position.y = 0.012;
  guide.visible = false;
  scene.add(guide);

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    // Resizing clears the canvas, and resize observers run after this
    // frame's render: draw now or the browser shows a blank frame.
    renderer.render(scene, camera);
  };
  new ResizeObserver(resize).observe(container);
  resize();

  return { renderer, scene, camera, footprints, guide, resize, lightAt };
}

const printGeo = (() => {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, 0.1, 0.045, 0, Math.PI * 2, false, 0);
  const g = new THREE.ShapeGeometry(shape, 16);
  g.rotateX(-Math.PI / 2);
  return g;
})();

const MAN_PRINT = new THREE.MeshBasicMaterial({ color: 0x6fa8ff, transparent: true, opacity: 0.55, depthWrite: false });
const LADY_PRINT = new THREE.MeshBasicMaterial({ color: 0xff7a8a, transparent: true, opacity: 0.55, depthWrite: false });

const NEXT_PRINT = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
// Shows through the body standing between the camera and the next step.
const NEXT_THROUGH = Object.assign(NEXT_PRINT.clone(), { opacity: 0.4, depthTest: false });

const DANCERS = [
  { role: 'leader', who: 'man', print: MAN_PRINT },
  { role: 'follower', who: 'lady', print: LADY_PRINT },
] as const;

/** Show one dancer's prints, with the print of event `next` highlighted. */
export interface PrintFocus {
  role: Role;
  next?: number;
}

/** Draws footprints and the body's path for steps in [fromEvent, toEvent). Without a focus, the path is the man's. */
export function drawFootprints(group: THREE.Group, timeline: Timeline, fromEvent: number, toEvent: number, focus?: PrintFocus): void {
  for (const child of [...group.children]) {
    group.remove(child);
    if (child instanceof THREE.Line) child.geometry.dispose();
  }
  const events = timeline.events.slice(fromEvent, toEvent);
  const shown = DANCERS.filter((d) => !focus || d.role === focus.role);
  events.forEach((e, i) => {
    const next = focus?.next === fromEvent + i;
    for (const { who, print } of shown) {
      const step = e[who];
      const m = new THREE.Mesh(printGeo, next ? NEXT_PRINT : print);
      m.position.copy(toWorld(step.footTo, (next ? 0.009 : 0.006) + i * 0.0001));
      m.rotation.y = step.footHeading;
      group.add(m);
      if (!next) continue;
      m.scale.setScalar(1.35);
      const through = m.clone();
      through.material = NEXT_THROUGH;
      through.renderOrder = 1;
      group.add(through);
    }
  });
  const { who, print } = shown[0]!;
  if (events.length) {
    const pts = [toWorld(events[0]![who].bodyFrom.pos, 0.01), ...events.map((e) => toWorld(e[who].bodyTo.pos, 0.01))];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: print.color, transparent: true, opacity: 0.6 }));
    group.add(line);
  }
}
