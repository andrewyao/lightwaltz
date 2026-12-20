import { expect, test, vi } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, SphereGeometry, type Material, type Object3D } from 'three';
import type { CompetitionRig } from './competition';
import { Humanoid, BALL_GOWN, DINNER_SUIT, type Presence } from './humanoid';

// The portrait meshes download at import, and the shadows paint a canvas.
// Both dancers share one skin material, as in portrait.ts.
vi.mock('./portrait', async () => {
  const three = await import('three');
  const complexion = new three.MeshStandardMaterial({ name: 'complexion' });
  const part = () => Object.assign(new three.Mesh(new three.SphereGeometry(), complexion), { castShadow: true });
  return { handModel: part, headModel: () => ({ head: new three.Group().add(part()), animate() {} }) };
});
vi.mock('./ballroom', async () => {
  const three = await import('three');
  return { ContactShadows: class extends three.Group { name = 'shadows'; } };
});

const pair = () => [new Humanoid(DINNER_SUIT), new Humanoid(BALL_GOWN)] as const;

function meshes(root: Object3D) {
  const out: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh) out.push(o); });
  return out;
}
const snapshot = (root: Object3D) => meshes(root).map((m) => ({
  mesh: m, castShadow: m.castShadow, material: m.material,
  fade: [m.material].flat().map(({ opacity, transparent, depthWrite, colorWrite }: Material) => ({ opacity, transparent, depthWrite, colorWrite })),
}));
/** Opacity of every material that is drawn. */
const opacities = (root: Object3D) => meshes(root).flatMap((m) => [m.material].flat()).filter((m) => m.colorWrite).map((m) => m.opacity);

function rig() {
  const model = new Group(), head = new Group();
  const body = new Mesh(new SphereGeometry(), new MeshStandardMaterial({ name: 'satin' }));
  body.castShadow = true;
  model.add(body, head);
  return { model, head, hips: new Group() } as unknown as CompetitionRig;
}

test('a ghost turns solid again with its original materials and shadows', () => {
  const [, lady] = pair();
  const before = snapshot(lady);
  expect(before.some((m) => m.fade.some((f) => f.transparent && f.opacity < 1)), 'the chiffon starts see-through').toBe(true);
  lady.setPresence('ghost');
  lady.setPresence('ghost');
  expect(Math.max(...opacities(lady))).toBeLessThan(0.5);
  expect(meshes(lady).some((m) => m.castShadow)).toBe(false);
  lady.setPresence('hidden');
  expect(lady.visible).toBe(false);
  lady.setPresence('solid');
  expect(lady.visible).toBe(true);
  expect(snapshot(lady)).toEqual(before);
  snapshot(lady).forEach((m, i) => expect(m.material).toEqual(before[i]!.material));
  expect(meshes(lady).every((m, i) => [m.material].flat().every((x, j) => x === [before[i]!.material].flat()[j]))).toBe(true);
});

test('fading one dancer leaves the other alone, including the skin they share', () => {
  const [man, lady] = pair();
  const before = snapshot(man);
  lady.setPresence('ghost');
  expect(snapshot(man)).toEqual(before);
  expect(Math.max(...opacities(man))).toBe(1);
});

test('the detailed model keeps the presence chosen before it loaded', () => {
  const faded: Record<Presence, (h: Humanoid) => void> = {
    solid: (h) => expect(Math.max(...opacities(h))).toBe(1),
    ghost: (h) => expect(Math.max(...opacities(h))).toBeLessThan(0.5),
    hidden: (h) => expect(h.visible).toBe(false),
    eyes: (h) => expect(Math.max(...opacities(h))).toBeLessThan(0.5),
  };
  for (const [presence, check] of Object.entries(faded) as [Presence, (h: Humanoid) => void][]) {
    const [, lady] = pair();
    lady.setPresence(presence);
    lady.wear(rig());
    lady.setPosed(true);
    check(lady);
    lady.setPresence('solid');
    faded.solid(lady);
  }
});

test('from the dancer\'s own eyes the head is not drawn, and the whole figure still casts a shadow', () => {
  const [man] = pair();
  const heads = () => meshes(man).filter((m) => [m.material].flat().some((x) => !x.colorWrite));
  man.setPresence('eyes');
  expect(heads()).toHaveLength(1);
  man.wear(rig());
  expect(heads()).toHaveLength(1);
  expect(meshes(man).filter((m) => !m.castShadow)).toEqual([]);
  man.setPresence('solid');
  expect(heads()).toHaveLength(0);
});
