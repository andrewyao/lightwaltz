// Offline bridge. Run with Node 24+ from the repository root. Pass a routine
// saved from the app to export it instead of the film's.
import './load.mjs';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { Vector3, Color } from 'three';
import assert from 'node:assert/strict';

globalThis.ProgressEvent ??= class extends Event {};
const {appendFigure, routineTimeline} = await import('../../src/model/routine.ts');
const {readRoutine} = await import('../../src/model/saved.ts');
const {poseCouple, JOINTS} = await import('../../src/motion/pose.ts');
const {headModel, handModel} = await import('../../src/render/portrait.ts');
const {Shoe, Bodice, Overskirt, fabric} = await import('../../src/render/tailoring.ts');

const out = process.env.WALTZ_OUT ?? 'renders/competition';
mkdirSync(out, {recursive:true});
const ids = ['naturalTurn','closedChangeRF','reverseTurn','whisk','chassePP','naturalTurn13'];
const saved = process.argv[2];
const routine = saved ? readRoutine(readFileSync(saved,'utf8')) : ids.reduce((r,id)=>appendFigure(r,id,undefined,{width:30,depth:20,margin:1}),
  {start:{pos:{x:-5,y:1.5}, heading:-Math.PI/4},entries:[]});
const timeline = routineTimeline(routine);
const LONGEST = 64*3;
assert(timeline.beats<=LONGEST,`This routine has ${Math.ceil(timeline.beats/3)} bars. The Blender build takes up to ${LONGEST/3}.`);
assert.equal(timeline.beats%1,0);
const fps = 30, framesPerBeat = 20;
const poses = Array.from({length:timeline.beats*framesPerBeat},(_,i)=>poseCouple(timeline,i/framesPerBeat));
const vec = v => [v.x,-v.z,v.y];
function joints(s) {
  const data = Object.fromEntries(JOINTS.map(k=>[k,vec(s[k])]));
  for (const side of ['l','r']) {
    const {normal,fingers} = s[side+'Palm'];
    data[side+'Normal']=vec(normal);
    data[side+'Fingers']=vec(fingers);
  }
  assert(Object.values(data).flat().every(Number.isFinite));
  return data;
}
const frames=poses.map(p=>{
  assert(p.man.lHand.distanceTo(p.lady.rHand)<1e-6);
  return [joints(p.man),joints(p.lady)];
});
const markers = routine.entries.map(({figureId},entryIndex)=>[figureId,1+framesPerBeat*timeline.events.find(e=>e.entryIndex===entryIndex).t0]);
writeFileSync(out+'/motion.json',JSON.stringify({fps,framesPerBeat,markers,frames}));

// Preserve local coordinates, vertex paint and winding of mirrored hands.
function geometry(obj) {
  obj.updateMatrixWorld(true);
  const v=[], c=[], f=[], panels=[];
  obj.traverse(m=>{
    if (!m.isMesh) return;
    const g=m.geometry, {position,color}=g.attributes;
    const base=v.length, flip=m.matrixWorld.determinant()<0;
    const mat=Array.isArray(m.material)?m.material[0]:m.material;
    // Keep the iris above the sclera after tessellation.
    if (m.parent?.parent===obj && m.geometry.type==='SphereGeometry' &&
        m.position.z>.015 && m.scale.x<.009) {
      m.matrixWorld.elements[14]+=.0026;
      m.matrixWorld.scale(new Vector3(1.13,1.13,1));
    }
    const pt=new Vector3(), col=new Color();
    for(let i=0;i<position.count;i++){
      v.push(pt.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld).toArray());
      c.push((color?col.fromBufferAttribute(color,i):mat.color).toArray());
    }
    for(let i=0;i<(g.index?.count??position.count);i+=3){
      const face=[0,1,2].map(j=>base+(g.index?.getX(i+j)??(i+j)));
      f.push(flip?face.reverse():face);
      if(Array.isArray(m.material)) panels.push(g.groups.find(group=>i>=group.start&&i<group.start+group.count)?.materialIndex??0);
    }
  });
  return {v,c,f,panels};
}
for (const man of [true,false]){
  const skin=fabric(man?0xcd9173:0xeaac8e);
  const body=new Bodice(man,fabric(man?0x131423:0xb41327),skin,man?fabric(0xfffffe):undefined);
  const data={head:geometry(headModel(man).head),body:geometry(body),
    lHand:geometry(handModel(man,true)),rHand:geometry(handModel(man,false)),
    shoe:geometry(new Shoe(man,fabric(man?0x10101b:0xe4b982)))};
  writeFileSync(out+'/'+(man?'leader':'follower')+'.json',JSON.stringify(data));
}
// Sample the existing leg-contact solver as guides for cloth dynamics.
const gown=new Overskirt(0xb41327,true);
const guides=poses.map(({lady,man},i)=>{
  gown.fit(lady,poses[Math.max(0,i-6)].lady,man);
  const p=gown.geometry.attributes.position;
  assert.equal(p.count,29*128);
  return Buffer.copyBytesFrom(p.array);
});
assert(!guides[0].equals(guides.at(-1)));
writeFileSync(out+'/drape.f32',Buffer.concat(guides));
console.log(frames.length, 'frames,', timeline.beats/3, 'bars,', markers.length, 'figures');
