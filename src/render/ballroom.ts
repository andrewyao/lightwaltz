import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { WALLS, type Room } from '../model/routine';

function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}

function materialMap(g: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(g.canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// Draw a seamless herringbone tile. Grain runs along each individual stave.
function parquet() {
  const g = canvas(1536, 1536);
  const random = THREE.MathUtils.seededRandom;
  random(83);
  const plank = () => {
    const tone = 115 + 32 * random();
    g.fillStyle = `rgb(${tone + 29},${tone - 25},${tone - 68})`;
    g.fillRect(0, 0, 384, 64);
    const wave = 3 * random(), phase = 6 * random();
    for (let k = 0; k < 190; k++) {
      const y = random() * 70 - 3, x = random() * 510 - 160;
      g.strokeStyle = random() < .5 ? 'rgba(63,23,7,.12)' : 'rgba(253,208,148,.11)';
      g.lineWidth = .4 + random() * 1.7;
      g.beginPath();
      for (let j = 0; j <= 8; j++) {
        const u = x + 26 * j;
        g.lineTo(u, y + wave * Math.sin(phase + y / 20 + u / 70) + random() * .85);
      }
      g.stroke();
    }
    g.fillStyle = '#30170888';
    g.fillRect(0, 0, 384, 1.7);
    g.fillRect(0, 0, 1.6, 64);
    g.fillStyle = '#ffe2b54d';
    g.fillRect(0, 63, 384, 1);
  };
  for (let j = -6; j < 24; j++) {
    for (let i = -6; i < 24; i++) {
      if ((i - j) % 12) continue;
      for (let side = 0; side <= 1; side++) {
        g.save();
        g.translate(i * 64 + side * 64, (j + side) * 64);
        g.rotate(side * Math.PI / 2);
        g.beginPath();
        g.rect(0, 0, 384, 64);
        g.clip();
        plank();
        g.restore();
      }
    }
  }
  return materialMap(g);
}

// A recessed window bay. Bake the distant city, velvet folds, mouldings
// and pools of warm light together so the hall takes one draw per wall.
function windowBay() {
  const g = canvas(1024, 1536);
  const random = THREE.MathUtils.seededRandom;
  random(358);
  function gradient(x: number, y: number, w: number, h: number, colors: string[], vertical = false) {
    const fill = g.createLinearGradient(x, y, vertical ? x : x + w, vertical ? y + h : y);
    colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
  }
  function glow(x: number, y: number, r: number, color: string) {
    const fill = g.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, color);
    fill.addColorStop(1, 'rgba(255,163,55,0)');
    g.fillStyle = fill;
    g.fillRect(x - r, y - r, 2*r, 2*r);
  }
  const brass = ['#432616','#ce9456','#ffe0a2','#99673b','#372118'];
  gradient(0,0,1024,1536,['#412925','#795039','#201d25','#795039','#412925']);
  g.beginPath();
  g.arc(512,505,317,Math.PI,2*Math.PI);
  g.lineTo(829,1240);
  g.lineTo(195,1240);
  g.closePath();
  g.strokeStyle = '#23191b';
  g.lineWidth = 58;
  g.stroke();
  g.strokeStyle = '#b48452';
  g.lineWidth = 8;
  g.stroke();
  g.save();
  g.clip();
  gradient(180,160,664,1100,['#122039','#435470','#9490a0','#483847'],true);
  for (let j = 0; j < 3; j++) {
    for (let x = 160; x < 850;) {
      const width = 18 + random() * 89;
      const y = 940 + j * 85 - random() * 220;
      g.fillStyle = ['#50516a','#30354b','#1a2032'][j]!;
      g.fillRect(x, y, width + 1, 1240 - y);
      for (let b = x + 5; b < x + width - 4; b += 11) {
        for (let k = y + 9; k < 1240; k += 14) {
          if (random() < .29) {
            g.fillStyle = random() > .55 ? '#ffda9899' : '#bdcfe766';
            g.fillRect(b,k,4,6);
          }
        }
      }
      x += width;
    }
  }
  for (let i = 0; i < 120; i++) glow(195+random()*634,930+random()*302,4+random()*19,'#ffdc93d4');
  for (let i = -3; i <= 3; i++) {
    g.save();
    g.translate(512,505);
    g.rotate(i * Math.PI / 7);
    gradient(-4,-325,8,325,['#130f17','#362e30','#936947']);
    g.restore();
  }
  for (let i = -2; i <= 2; i++) gradient(505 + 105*i,500,14,760,['#0f101b','#33282c','#926b49']);
  for (let y = 505; y <= 1240; y += 181) gradient(190,y,650,14,['#855e40','#2f2427','#10101a'],true);
  g.restore();
  for (let side = 0; side < 2; side++) {
    g.save();
    if (side) { g.translate(1024,0); g.scale(-1,1); }
    for (let y = 100; y < 1480; y++) {
      const t = Math.min(1,(y - 100) / 865);
      const width = 245 - 137*t*t + Math.max(0,y-980)*.22;
      const x = 247 + 53*Math.sin(Math.PI*t);
      for (let k = -4; k < 4; k++) {
        gradient(x + width*k/8,y,width/8+1,1,['#0a0c19','#242032','#443749','#151324']);
      }
    }
    gradient(186,958,128,23,brass,true);
    gradient(0,0,134,1536,['#231718','#523328','#855c40','#352223','#1c1217']);
    for (const x of [9,20,108,119]) gradient(x,0,6,1536,brass);
    glow(68,803,235,'#ffac4aba');
    gradient(48,772,38,221,brass);
    for (const x of [38,66,94]) {
      const y = x === 66 ? 740 : 793;
      gradient(x-5,y,10,164,brass);
      gradient(x-11,y-61,22,82,['#ffaf59','#fff7d6','#ffd17c']);
      glow(x,y-21,93,'#ffbf46c7');
      gradient(x-8,y-57,16,72,['#ffe7a4','#fffae2','#ffe7a4']);
    }
    g.restore();
  }
  gradient(0,1232,1024,304,['#231517','#492921','#2b1a1a','#100e14'],true);
  for (let i = 0; i < 4; i++) {
    for (const d of [0,10,27]) {
      g.strokeStyle = d === 10 ? '#191016' : '#805239';
      g.lineWidth = d === 10 ? 10 : 3;
      g.strokeRect(8+i*256+d,1283+d,240-d*2,191-d*2);
    }
  }
  for (const y of [25,85,108,1232,1260,1490]) gradient(0,y,1024,15,brass,true);
  gradient(0,1504,1024,32,['#492d21','#100d13'],true);
  const soft = canvas(g.canvas.width, g.canvas.height);
  soft.filter = 'blur(5px)';
  for (const x of [-1024, 0, 1024]) soft.drawImage(g.canvas, x, 0);
  return materialMap(soft);
}

function varnish(geometry: THREE.PlaneGeometry) {
  const mirror = new Reflector(geometry, { textureWidth: 512, textureHeight: 384, multisample: 0 });
  const target = mirror.getRenderTarget();
  target.texture.generateMipmaps = true;
  target.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const shader = mirror.material as THREE.ShaderMaterial;
  shader.transparent = true;
  shader.depthWrite = false;
  shader.vertexShader = `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 eye;
    void main() {
      vUv = textureMatrix * vec4(position, 1.);
      eye = cameraPosition - (modelMatrix * vec4(position, 1.)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`;
  shader.fragmentShader = `
    uniform sampler2D tDiffuse;
    varying vec3 eye;
    varying vec4 vUv;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      float blur = smoothstep(1., 8., vUv.w);
      vec3 reflection = textureLod(tDiffuse, uv, 1.25 + blur * 2.5).rgb;
      float grazing = 1. - abs(normalize(eye).y);
      gl_FragColor = vec4(reflection, (.12 + .21 * blur) * smoothstep(0., .4, grazing));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = .0004;
  mirror.renderOrder = -2;
  return mirror;
}

const SIGN = { width: 2.5, height: .62, every: 7 };

/** A plaque naming a wall. */
function sign(name: string) {
  const g = canvas(1024, 254);
  g.fillStyle = '#1d1219';
  g.fillRect(0, 0, 1024, 254);
  g.strokeStyle = g.fillStyle = '#f0cf86';
  g.lineWidth = 10;
  g.strokeRect(16, 16, 992, 222);
  g.font = 'italic 600 136px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 512, 134);
  const map = new THREE.CanvasTexture(g.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(SIGN.width, SIGN.height), new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: false }));
}

export function ballroom(room: Room) {
  const hall = new THREE.Group();
  const w = room.width + 8, d = room.depth + 8;
  const wood = parquet();
  wood.repeat.set(w / 3.6, d / 3.6);
  const geometry = new THREE.PlaneGeometry(w, d);
  const floor = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xe4cabb, map: wood, bumpMap: wood, bumpScale: .002, roughness: .78,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  hall.add(floor, varnish(geometry));
  const bay = windowBay();
  const walls = new THREE.Group();
  hall.add(walls);
  for (let i = 0; i < 4; i++) {
    const width = i % 2 ? d : w, distance = (i % 2 ? w : d) / 2;
    const map = bay.clone();
    map.repeat.x = Math.round(width / 3.5);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(width, 5.25), new THREE.MeshBasicMaterial({ map, color: 0x958995 }));
    wall.rotation.y = i * Math.PI / 2;
    wall.position.set(-distance*Math.sin(wall.rotation.y), 2.625, -distance*Math.cos(wall.rotation.y));
    walls.add(wall);
    // Repeat the sign along the wall, so that one is in view from most places.
    // The far wall from the first is built first.
    const plaque = sign(WALLS[(i + 2) % 4]!);
    const count = Math.max(1, Math.round(width / SIGN.every));
    for (let k = 0; k < count; k++) {
      const copy = plaque.clone();
      copy.position.set(((k + .5) / count - .5) * width, .55, .03);
      wall.add(copy);
    }
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({color: 0x261c22}));
  ceiling.position.y = 5.25;
  ceiling.rotation.x = Math.PI / 2;
  walls.add(ceiling);
  return hall;
}

// A broad shadow under each shoe and a smaller one at the ball of
// the foot. The heel contribution fades as the dancers rise onto toes.
export class ContactShadows extends THREE.Group {
  private readonly patches: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];

  constructor() {
    super();
    const g = canvas(96, 96);
    const fill = g.createRadialGradient(48,48,0,48,48,48);
    fill.addColorStop(0, '#140705ff');
    fill.addColorStop(.38, '#14070590');
    fill.addColorStop(1, '#14070500');
    g.fillStyle = fill;
    g.fillRect(0,0,96,96);
    const map = materialMap(g);
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
      m.renderOrder = -1;
      this.patches.push(m);
      this.add(m);
    }
  }

  fit(ankle: THREE.Vector3, toe: THREE.Vector3, index: number, height: number) {
    const patch = this.patches[index*2]!, contact = this.patches[index*2+1]!;
    const lift = Math.max(0, ankle.y - height);
    patch.position.copy(ankle).lerp(toe,.44).setY(.001);
    contact.position.copy(ankle).lerp(toe,.87).setY(.001);
    patch.rotation.y = contact.rotation.y = Math.atan2(toe.x - ankle.x, toe.z - ankle.z);
    patch.scale.set(.32 + lift, 1, .63 + lift);
    contact.scale.set(.17, 1, .26);
    patch.material.opacity = .86 / (1 + 18 * lift);
    contact.material.opacity = .83 * THREE.MathUtils.clamp(1.32 - 14 * toe.y, 0, 1);
  }
}
