import { expect, test } from 'vitest';
import { Group, type Matrix4, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { appendFigure, generateRoutine, levelsUpTo, routineTimeline, type Routine } from '../model/routine';
import { FOREFOOT, LADY, MAN, poseCouple, TOE_HEIGHT, type Skeleton } from '../motion/pose';
import { CompetitionRig } from './competition';
import { Panels } from './panels';
import { Bodice, Overskirt } from './tailoring';
import leader from './assets/leader.glb?url&inline';
import follower from './assets/follower.glb?url&inline';

async function skin(url: string, man: boolean) {
  const bytes = await (await fetch(url)).arrayBuffer();
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '');
  expect(gltf.animations).toHaveLength(0);
  expect(gltf.cameras).toHaveLength(0);
  return new CompetitionRig(gltf.scene, man);
}

const pair = () => Promise.all([skin(leader, true), skin(follower, false)]);
const figures = ['whisk', 'chassePP', 'runningSpinTurn', 'backSideLock', 'bounceFallaway', 'tumbleTurn', 'throwawayOversway'] as const;
const film = routineTimeline(figures.reduce<Routine>((routine, id) =>
  appendFigure(routine, id, undefined, { width: 30, depth: 20, margin: 1 }),
  { start: { pos: { x: -5, y: 1.5 }, heading: -Math.PI / 4 }, entries: [] }));
const open = routineTimeline(generateRoutine({ seed: 7, bars: 32, levels: levelsUpTo('open') }));

/** The joints that put the rig in its exported bind pose. */
function bindPose(frames: Map<string, Matrix4>, { ankle, foot }: typeof MAN) {
  const at = (bone: string, x = 0, y = 0, z = 0) => new Vector3(x, y, z).applyMatrix4(frames.get(bone)!);
  const axis = (bone: string, x: number, y: number, z: number) => new Vector3(x, y, z).transformDirection(frames.get(bone)!);
  const side = (s: 'l' | 'r') => ({
    [`${s}Clavicle`]: at(`${s}Clavicle`),
    [`${s}Shoulder`]: at(`${s}Shoulder`), [`${s}Elbow`]: at(`${s}Elbow`), [`${s}Wrist`]: at(`${s}Hand`),
    [`${s}Hip`]: at(`${s}Hip`), [`${s}Knee`]: at(`${s}Knee`), [`${s}Ankle`]: at(`${s}Shoe`),
    [`${s}Ball`]: at(`${s}Shoe`, 0, TOE_HEIGHT - ankle, foot - FOREFOOT), [`${s}Toe`]: at(`${s}Toe`, 0, 0, FOREFOOT),
    [`${s}Palm`]: { normal: axis(`${s}Hand`, 1, 0, 0), fingers: axis(`${s}Hand`, 0, 1, 0) },
  });
  return {
    pelvis: at('Hips'), waist: at('Spine2'), chest: at('Neck'), neck: at('Neck', 0, 1), head: at('Head'), headFront: at('Head', 0, 0, 1),
    ...side('l'), ...side('r'),
  } as unknown as Skeleton;
}

test('the rig reproduces the exported bind frames at the solver’s proportions', async () => {
  const [his, hers] = await pair();
  for (const [rig, size] of [[his, MAN], [hers, LADY]] as const) {
    const body = rig.model.getObjectsByProperty('isSkinnedMesh', true)[0] as SkinnedMesh;
    const { bones, boneInverses } = body.skeleton;
    const frames = new Map(bones.map((bone, i) => [bone.name, boneInverses[i]!.clone().invert()]));
    const s = bindPose(frames, size);
    for (const side of ['l', 'r'] as const) {
      for (const [a, b, length] of [
        ['Hip', 'Knee', size.thigh], ['Knee', 'Ankle', size.shin],
        ['Shoulder', 'Elbow', size.upperArm], ['Elbow', 'Wrist', size.forearm],
      ] as const) {
        expect(s[`${side}${a}`].distanceTo(s[`${side}${b}`]), side + b).toBeCloseTo(length, 4);
      }
    }
    rig.fit(s);
    rig.model.updateMatrixWorld();
    for (const bone of bones) {
      const rest = frames.get(bone.name)!;
      const error = bone.matrixWorld.elements.map((x, j) => Math.abs(x - rest.elements[j]!));
      expect(Math.max(...error), bone.name).toBeLessThan(.00002);
    }
  }
  expect(() => new CompetitionRig(new Group(), true)).toThrow();
});

test('hands and shoes follow contact targets in the film and generated routines', async () => {
  const [his, hers] = await pair();
  const skins: SkinnedMesh[] = [];
  hers.model.traverse(node => {
    if (node instanceof SkinnedMesh && /^(Skin|Carmine satin)/.test(node.material.name)) skins.push(node);
  });
  let gap = 0;
  for (const tl of [film, open]) {
    for (let beat = 0; beat < tl.beats; beat += 1.25) {
      const { man, lady } = poseCouple(tl, beat)!;
      for (const [rig, s, size] of [[his, man, MAN], [hers, lady, LADY]] as const) {
        rig.fit(s);
        rig.model.updateMatrixWorld();
        for (const side of ['l', 'r'] as const) {
          const hand = rig.model.getObjectByName(side + 'Hand')!.matrixWorld;
          const shoe = rig.model.getObjectByName(side + 'Shoe')!.matrixWorld;
          expect(new Vector3().applyMatrix4(hand).distanceTo(s[`${side}Wrist`])).toBeLessThan(1e-6);
          expect(new Vector3(0, 1, 0).transformDirection(hand).distanceTo(s[`${side}Palm`].fingers)).toBeLessThan(1e-6);
          const ball = new Vector3(0, TOE_HEIGHT - size.ankle, size.foot - FOREFOOT).applyMatrix4(shoe);
          expect(ball.distanceTo(s[`${side}Ball`])).toBeLessThan(1e-6);
          const toe = new Vector3(0, 0, FOREFOOT).applyMatrix4(rig.model.getObjectByName(side + 'Toe')!.matrixWorld);
          expect(toe.distanceTo(s[`${side}Toe`])).toBeLessThan(1e-6);
        }
      }
      const palm = new Vector3(0, .076, 0).applyMatrix4(his.model.getObjectByName('rHand')!.matrixWorld);
      const ray = new Raycaster(palm, man.rPalm.normal.clone().negate());
      for (const mesh of skins) mesh.computeBoundingSphere();
      const hit = ray.intersectObjects(skins)[0];
      // His palm centre sits 23 mm outside the supporting contact.
      expect(hit, `shoulder blade at beat ${beat}`).toBeDefined();
      gap = Math.max(gap, Math.abs(hit!.distance - .023));
    }
  }
  expect(gap).toBeLessThan(.009);
});

test('the skinned bodice follows the solver’s curved spine through sway and stretch', async () => {
  const [, hers] = await pair();
  const material = new MeshBasicMaterial();
  const curve = new Bodice(false, material, material);
  const rest = curve.geometry.getAttribute('position').clone();
  const skins: SkinnedMesh[] = [];
  hers.model.traverse(node => {
    if (node instanceof SkinnedMesh && /^(Skin|Carmine satin|Garnet velvet)/.test(node.material.name)) skins.push(node);
  });
  let worst = 0;
  for (const beat of [2.4, 5.3, 9.25, 14.5, 20]) {
    const { lady } = poseCouple(film, beat)!;
    hers.fit(lady);
    hers.model.updateMatrixWorld();
    curve.fit(lady);
    const skinned = skins.flatMap(mesh => Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) =>
      mesh.localToWorld(mesh.getVertexPosition(i, new Vector3()))));
    const surface = curve.geometry.getAttribute('position');
    for (let i = 0; i < surface.count; i++) {
      // Bones turn with the sway where the solver's surface shears, so compare along the middle.
      if (Math.abs(rest.getX(i)) > .03) continue;
      const point = new Vector3().fromBufferAttribute(surface, i).add(curve.position);
      worst = Math.max(worst, Math.sqrt(Math.min(...skinned.map(v => v.distanceToSquared(point)))));
    }
  }
  expect(worst).toBeLessThan(.026);
});

test('waist, floats and tails stay attached through seeks and reproduce their folds', async () => {
  const rig = await skin(follower, false);
  const skirt = new Overskirt(0xa51432, true);
  const floats = new Panels(false), tails = new Panels(true);
  function sample(beat: number, delay = .24) {
    const { lady, man } = poseCouple(film, beat)!;
    const past = poseCouple(film, Math.max(0, beat - delay))!;
    rig.fit(lady);
    skirt.fit(lady, past.lady, man, rig.hips.matrixWorld);
    floats.fit(lady, past.lady, man);
    tails.fit(man, past.man, lady);
    const seam = new Vector3().fromBufferAttribute(skirt.geometry.attributes.position!, 0)
      .add(skirt.position).applyMatrix4(rig.hips.matrixWorld.clone().invert());
    expect(seam.distanceTo(new Vector3(0, .128, .078))).toBeLessThan(1e-6);
    const layers: Float32Array[] = [];
    for (const item of [skirt, floats, tails]) {
      item.traverse(mesh => {
        if (mesh instanceof Mesh) layers.push(mesh.geometry.attributes.position.array.slice());
      });
    }
    expect(floats.children[0]!.position.distanceTo(lady.lWrist)).toBeLessThan(1e-6);
    expect(tails.children[1]!.position.distanceTo(man.pelvis)).toBeLessThan(1e-6);
    return [...layers, skirt.geometry.getAttribute('color').array.slice()];
  }
  const spin = sample(9.25);
  sample(23.75);
  sample(0);
  sample(4.2);
  const replay = sample(9.25), still = sample(9.25, 0);
  expect(spin).toHaveLength(7);
  for (const [i, points] of spin.entries()) {
    expect(points.every(Number.isFinite)).toBe(true);
    expect(points.every((p, j) => p === replay[i]![j])).toBe(true);
    if (i < 6) expect(points.some((p, j) => p !== still[i]![j])).toBe(true);
  }
});

test('the gown fades continuously and translucent fabric leaves depth and shadow maps alone', () => {
  const skirt = new Overskirt(0xa51432, true);
  const alpha = skirt.geometry.getAttribute('color');
  const panels = skirt.geometry.groups.at(-1)!.count / 6;
  for (const [row, opacity] of [[0, 1], [8, .82], [18, .5], [28, .3]] as const) {
    expect(alpha.getW(row * panels)).toBeCloseTo(opacity);
  }
  for (let i = panels; i < alpha.count; i += panels) {
    expect(alpha.getW(i)).toBeLessThanOrEqual(alpha.getW(i - panels));
  }
  expect((skirt.children[0] as Mesh).material).toMatchObject({ opacity: .17 });
  for (const group of [skirt, new Panels(false)]) {
    group.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return;
      expect(mesh.castShadow).toBe(false);
      for (const mat of [mesh.material].flat()) {
        expect(mat.transparent).toBe(true);
        expect(mat.depthWrite).toBe(false);
      }
    });
  }
});
