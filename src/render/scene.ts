import * as THREE from 'three';
import type { Room } from '../model/routine';
import type { Timeline } from '../motion/choreography';
import { toWorld } from '../motion/pose';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  footprints: THREE.Group;
  resize: () => void;
}

function floorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d')!;
  const plank = 64;
  for (let y = 0; y < c.height; y += plank) {
    let x = -((y / plank) % 3) * 120;
    while (x < c.width) {
      const w = 260 + ((x * 7 + y * 3) % 140);
      const tone = 150 + ((x * 13 + y * 17) % 30);
      g.fillStyle = `rgb(${tone + 30}, ${tone - 10}, ${tone - 60})`;
      g.fillRect(x, y, w, plank);
      g.fillStyle = 'rgba(40,20,5,0.35)';
      g.fillRect(x, y, 2, plank);
      x += w;
    }
    g.fillStyle = 'rgba(40,20,5,0.45)';
    g.fillRect(0, y, c.width, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Arrows along each wall pointing in the line of dance. */
function lodArrows(room: Room): THREE.Group {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0.45, 0);
  shape.lineTo(-0.25, 0.22);
  shape.lineTo(-0.1, 0);
  shape.lineTo(-0.25, -0.22);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0xf3d9a4, transparent: true, opacity: 0.55 });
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
  scene.fog = new THREE.Fog(0x14101a, 28, 60);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);

  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x918199, 1.65));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.2);
  key.position.set(6, 14, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera;
  sc.left = -room.width / 2 - 1;
  sc.right = room.width / 2 + 1;
  sc.top = room.depth / 2 + 1;
  sc.bottom = -room.depth / 2 - 1;
  sc.near = 1;
  sc.far = 40;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb4ceff, 1.55);
  rim.position.set(-8, 6, -10);
  scene.add(rim);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(room.width, room.depth),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.55, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(room.width, 0.001, room.depth)),
    new THREE.LineBasicMaterial({ color: 0xf3d9a4, transparent: true, opacity: 0.6 }),
  );
  border.position.y = 0.003;
  scene.add(border);
  scene.add(lodArrows(room));

  const surround = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0x1d1722, roughness: 1 }));
  surround.rotation.x = -Math.PI / 2;
  surround.position.y = -0.01;
  surround.receiveShadow = true;
  scene.add(surround);

  const footprints = new THREE.Group();
  scene.add(footprints);

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  return { renderer, scene, camera, footprints, resize };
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

/** Draws footprints and the man's path for steps in [fromEvent, toEvent). */
export function drawFootprints(group: THREE.Group, timeline: Timeline, fromEvent: number, toEvent: number): void {
  for (const child of [...group.children]) {
    group.remove(child);
    if (child instanceof THREE.Line) child.geometry.dispose();
  }
  const events = timeline.events.slice(fromEvent, toEvent);
  events.forEach((e, i) => {
    for (const [step, mat] of [
      [e.man, MAN_PRINT],
      [e.lady, LADY_PRINT],
    ] as const) {
      const m = new THREE.Mesh(printGeo, mat);
      m.position.copy(toWorld(step.footTo, 0.006 + i * 0.0001));
      m.rotation.y = step.footHeading;
      group.add(m);
    }
  });
  if (events.length) {
    const pts = [toWorld(events[0]!.man.bodyFrom.pos, 0.01), ...events.map((e) => toWorld(e.man.bodyTo.pos, 0.01))];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x6fa8ff, transparent: true, opacity: 0.6 }));
    group.add(line);
  }
}
