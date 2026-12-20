import * as THREE from 'three';
import type { Timeline } from '../motion/choreography';
import { clamp, dir, lerp2, smoothstep, sub, type Vec2 } from '../motion/geometry';
import { leaderLandings, toWorld, type CouplePose, type Landing } from '../motion/pose';

export interface View {
  position: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
  /** Vertical field of view, degrees. */
  fov: number;
}

/** A narrow window needs more to keep both feet in frame. */
const eyeFov = (aspect: number) => aspect < 1 ? 92 : 78;

/** Beats the gaze takes to move on after a foot lands. */
const GLANCE = .4;
/** Where he looks with no step to come, in metres ahead. */
const REST = .6;

/**
 * The leader's view of the floor, with his facing up the screen. The gaze
 * leans towards the next print but stays near his feet, so a backward step
 * shows at the bottom of the frame instead of swinging the view around.
 */
export function leaderView(timeline: Timeline, pose: CouplePose, beat: number, aspect: number): View {
  const { head, headFront } = pose.man;
  const position = head.clone().lerp(headFront, .8);
  const ahead = dir(pose.manBody.heading);
  const eye: Vec2 = { x: position.x, y: -position.z };
  const rest = { x: eye.x + ahead.x * REST, y: eye.y + ahead.y * REST };
  const landings = leaderLandings(timeline);
  const k = landings.findIndex(l => l.beat > beat);
  const next = landings[k]?.ball ?? rest;
  const previous = k < 0 ? landings.at(-1) : landings[k - 1];
  const aim = previous ? lerp2(previous.ball, next, smoothstep((beat - previous.beat) / GLANCE)) : next;
  const away = sub(aim, eye);
  const forward = clamp(.3 + .45 * (away.x * ahead.x + away.y * ahead.y), -.35, .85);
  const left = clamp(.4 * (away.y * ahead.x - away.x * ahead.y), -.4, .4);
  const target = toWorld({
    x: eye.x + ahead.x * forward - ahead.y * left,
    y: eye.y + ahead.y * forward + ahead.x * left,
  });
  return { position, target, up: toWorld(ahead), fov: eyeFov(aspect) };
}

/** Length of the marker, and how far its centre lies behind the ball of the foot. */
const LENGTH = .34;
const WIDTH = .17;
const BEHIND = .084;
/** The next step, then the two after it. */
const FADE = [1, .42, .2];

function soleTexture(foot: Landing['foot'], count: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.save();
  if (foot === 'L') {
    g.translate(256, 0);
    g.scale(-1, 1);
  }
  // A right sole, toe up: the big toe is on the left, the waist cuts in below it.
  g.beginPath();
  g.moveTo(96, 24);
  g.bezierCurveTo(170, 0, 236, 90, 232, 190);
  g.bezierCurveTo(228, 270, 204, 300, 204, 380);
  g.bezierCurveTo(204, 520, 64, 520, 66, 390);
  g.bezierCurveTo(68, 310, 36, 240, 30, 160);
  g.bezierCurveTo(26, 90, 50, 38, 96, 24);
  g.closePath();
  g.fillStyle = '#2f7bffd0';
  g.fill();
  g.lineWidth = 12;
  g.strokeStyle = '#e8f2ff';
  g.stroke();
  g.restore();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 130px system-ui, sans-serif';
  g.fillText(foot, 128, 172);
  g.font = '700 84px system-ui, sans-serif';
  g.fillText(count, 133, 404);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The leader's next few steps, marked on the floor with their foot and count. */
export class NextSteps extends THREE.Group {
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly marks = FADE.map((opacity, i) => {
    const geometry = new THREE.PlaneGeometry(WIDTH, LENGTH).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
    const mark = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      transparent: true, opacity, depthWrite: false, toneMapped: false,
    }));
    // Over the floor's shadows and mirror, under the translucent dancers.
    mark.renderOrder = -1 + (FADE.length - i) * .1;
    this.add(mark);
    return mark;
  });

  update(timeline: Timeline, beat: number): void {
    const landings = leaderLandings(timeline);
    const first = landings.findIndex(l => l.beat > beat);
    this.marks.forEach((mark, i) => {
      const landing = first < 0 ? undefined : landings[first + i];
      mark.visible = !!landing;
      if (!landing) return;
      const { foot, count, ball, heading } = landing;
      const key = foot + count;
      let map = this.textures.get(key);
      if (!map) this.textures.set(key, map = soleTexture(foot, count));
      if (mark.material.map !== map) {
        mark.material.map = map;
        mark.material.needsUpdate = true;
      }
      const ahead = dir(heading);
      mark.position.copy(toWorld({ x: ball.x - ahead.x * BEHIND, y: ball.y - ahead.y * BEHIND }, .008 - i * .0005));
      mark.rotation.y = heading;
    });
  }
}
