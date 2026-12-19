import {test} from 'vitest'
import {FIGURES} from './src/data/figures'
import {buildTimeline} from './src/motion/choreography'
import {poseCouple} from './src/motion/pose'
import {Vector3} from 'three'
import {generateRoutine,routineTimeline} from './src/model/routine'
import {LEVELS} from './src/model/types'
function dist([a,b],[c,d]){
 let u=b.clone().sub(a),v=d.clone().sub(c),w=a.clone().sub(c)
 let l=u.dot(u),m=v.dot(v),n=u.dot(v),p=u.dot(w),q=v.dot(w)
 let x=Math.max(0,Math.min(1,(n*q-m*p)/(l*m-n*n)||0))
 let y=Math.max(0,Math.min(1,(n*x+q)/m))
 x=Math.max(0,Math.min(1,(n*y-p)/l))
 return w.addScaledVector(u,x).addScaledVector(v,-y).length()
}
test('scan',()=>{
 let stats={},N=0
 let n=Number(process.env.STEPS||40)
 for(const id of process.env.IDS?.split(',')||[...FIGURES.map(f=>f.id),'3']){
 const tl=Number(id)?routineTimeline(generateRoutine({seed:+id,bars:48,levels:LEVELS})):buildTimeline([{figureId:id,adjust:0}],{pos:{x:0,y:0},heading:0})
 let prev
 for(let j=0;j<=tl.beats*n;j++){
 const t=j/n,q=poseCouple(tl,t)
 N++
 const record=(k,d,goal,detail='')=>{
 let s=stats[k]??={min:1,count:0,bad:0}
 if(d<s.min){s.min=d;s.at=[id,t,detail].join(' ')}
 if(d<goal)s.count++
 if(d<goal*.6)s.bad++
 }
 let legs=[],info=[]
 for(let who of ['man','lady']){
 let s=q[who],left=s.lHip.clone().sub(s.rHip).normalize(),fwd=left.clone().cross(new Vector3(0,1,0))
 for(let part of ['Knee','Ankle','Toe']){
 let v=s['l'+part].clone().sub(s['r'+part])
 record('side'+part,v.dot(left),.09,who)
 if(prev)for(let side of ['l','r'])record('motion'+part,-s[side+part].distanceTo(prev[who][side+part])*n,-4,who)
 }
 for(let side of ['l','r']){
 const [a,b,c,d]=['Hip','Knee','Ankle','Toe'].map(p=>s[side+p])
 const f=d.clone().sub(c).setY(0).normalize()
 legs.push([[a,b],[b,c],[c.clone().addScaledVector(f,-.035).setY(0),d.clone().addScaledVector(f,.02).setY(0)]])
 const local=v=>v.clone().sub(q.man.pelvis).dot(q.man.lHip.clone().sub(q.man.rHip).normalize())
 info.push([local(b),local(c),local(d),c.clone().sub(s.pelvis).dot(fwd)].map(x=>Math.round(x*100)).join(' '))
 }
 }
 for(let a=0;a<4;a++)for(let b=a+1;b<4;b++){
 const k=a<2&&b>=2?'pair':'own'
 for(let [u,v] of [[0,0],[1,1],[0,1],[1,0],[1,2],[2,1],[2,2]]){
 const d=dist(legs[a][u],legs[b][v])
 record(k+Math.min(u,v)+Math.max(u,v),d,u===2&&v===2?.088:.105,''+a+b)
 }}
 if(process.env.PRINT)console.log(t,info.join(' | '))
 prev=q
 }}
 console.log(N,Object.entries(stats).map(([k,s])=>[k,s.min.toFixed(4),s.at,s.count,s.bad].join(' ')).join('\n'))
},30000)
test('inspect',()=>{
 for(const item of process.env.SHOW?.split(',')||[]){
 const [id,...times]=item.split(':')
 const tl=Number(id)?routineTimeline(generateRoutine({seed:+id,bars:48,levels:LEVELS})):buildTimeline([{figureId:id,adjust:0}],{pos:{x:0,y:0},heading:0})
 for(const time of times){
 const t=+time,q=poseCouple(tl,t)
 const x=q.man.lHip.clone().sub(q.man.rHip).normalize(),z=x.clone().cross(new Vector3(0,1,0))
 const local=v=>[v.clone().sub(q.man.pelvis).dot(x),v.y,v.clone().sub(q.man.pelvis).dot(z)].map(y=>Math.round(y*1000).toString().padStart(4)).join(' ')
 console.log(id,t)
 for(let [s,l] of [[q.man,'l'],[q.lady,'r'],[q.man,'r'],[q.lady,'l']]){
 let [h,k,a,d]=['Hip','Knee','Ankle','Toe'].map(j=>s[l+j])
 console.log((s===q.man?'M':'F')+l,local(h),'->',local(k),'->',local(a),'->',local(d),k.clone().sub(h).angleTo(a.clone().sub(k)).toFixed(3),'toe',(d.distanceTo(poseCouple(tl,0)[s===q.man?'man':'lady'][l+'Toe'])).toFixed(4))
 }
 }}
})
test('first',()=>{
 const tl=buildTimeline([{figureId:'naturalTurn',adjust:0}],{pos:{x:0,y:0},heading:0})
 for(let i=0;i<=6;i++) {
 let {man:m,lady:l}=poseCouple(tl,i/10)
 console.log('first',i,m.lToe.toArray(),l.rToe.toArray(),m.lHip.clone().sub(m.rHip).x)
 }
})
