import highlights from '../../local_host/highlights.cjs'
import * as T from 'three'
const $=id=>document.getElementById(id)
const {Recorder,fields}=highlights
const v=(...args)=>new T.Vector3(...args)
const mix=(a,b,u)=>a+(b-a)*u
const views=['赛事转播','球员 1','球员 2','场边低机位']

// Uses the existing rigs and lighting. No simulation, input or scoring runs on replay frames.
export function broadcast({camera,people,bird,pose,reachPose,play,burst,effects,wind,render,net}){
 let recorder,clips,film,seen,view=0,shot,transition,buffer=[]
 const aim=v(0,1.5,0)
 function reset(){
  stop();recorder=new Recorder();clips=[];seen=shot=0;buffer=[]
  $('archive').replaceChildren()
 }
 function audience(n){
  $('crowd').hidden=!n
  $('watchCount').textContent=$('crowd').textContent=`◉ ${n} 人观战`
 }
 function watch(active){
  view=0;transition=null;buffer=[]
  $('hud').classList.toggle('watching',active);$('hud').classList.remove('clean')
  $('broadcast').hidden=!active;$('cleanView').textContent='隐藏界面'
  $('cameraMode').textContent=views[0]+' · C'
  audience(0)
 }
 $('exitWatch').onclick=()=>net().leave()
 $('cleanView').onclick=()=>{$('cleanView').textContent=$('hud').classList.toggle('clean')?'显示界面':'隐藏界面'}
 $('cameraMode').onclick=()=>{
  view=(view+1)%views.length
  $('cameraMode').textContent=views[view]+' · C'
  transition={angle:Math.atan2(camera.position.x,camera.position.z),time:0}
 }
 function liveCamera(dt){
  const p=people[view===2?1:0].root.position, b=bird.position
  const behind=view===1||view===2,side=view===3
  let theta=[0,0,Math.PI,1.39][view]
  if(behind)theta+=(view===1?1:-1)*p.x*.034
  if(transition){
   const u=Math.min(1,transition.time+=dt*1.45),d=theta-transition.angle
   theta=transition.angle+Math.atan2(Math.sin(d),Math.cos(d))*u*u*(3-2*u)
   if(u===1)transition=null
  }
  const radius=behind?Math.max(14.2,Math.abs(p.z)+9.2):side?11.7:16
  const a=1-Math.exp(-dt*6)
  camera.position.lerp(v(radius*Math.sin(theta),behind?5.05:side?1.05:8.6,radius*Math.cos(theta)),a)
  aim.lerp(v(behind?p.x*.16:0,(side?1.07:1.42)+Math.max(0,b.y-3.5)*.33,side?b.z*.23:0),a)
  camera.lookAt(aim)
  camera.fov=mix(camera.fov,Math.max(transition?55:side?46:48,Math.atan(((side||transition) ? .96 : .58)/camera.aspect)*360/Math.PI),a)
  camera.updateProjectionMatrix()
 }
 function reconnect(){
  if(film&&!film.manual)seen=film.c.game-1
  stop();buffer=[]
 }
 function queue(m){
  buffer.push({m,at:performance.now()+120})
  if(buffer.length>12)buffer.shift()
 }
 function drain(now,sync){
  while(buffer.length&&buffer[0].at<=now){
   const {m,at}=buffer.shift();m.at=at;sync(m)
  }
 }
 function next(snap,now){
  const b=buffer[0]
  if(!b||snap.phase!=='play'||b.m.phase!=='play'||b.m.shot!==snap.shot)return null
  return {players:b.m.players,flight:b.m.flight,alpha:Math.min(1,(now-snap.at)/Math.max(1,b.at-snap.at))}
 }
 function store(clip){
  clips[clip.game-1]=clip
  $('archive').replaceChildren()
  for(const c of clips)if(c){
   const btn=document.createElement('button')
   btn.textContent=`▶ 第 ${c.game} 局回放`;btn.onclick=()=>start(c,true)
   $('archive').append(btn)
  }
 }
 function capture(phase,series,score,rally,f){
  if(!f)return
  const clip=recorder.record({phase,series,score,rally,shot,flight:{...f,by:people.indexOf(f.by)},ball:bird.position,
   players:people.map(p=>({...p,x:p.root.position.x,z:p.root.position.z}))})
  if(clip)store(clip)
 }
 function start(c,manual,elapsed=0){
  if(film||!c)return
  const saved=people.map(p=>({...p,position:p.root.position.clone()}))
  film={c,manual,elapsed,saved,position:camera.position.clone(),rotation:camera.quaternion.clone(),fov:camera.fov,
   ball:bird.position.clone(),spin:bird.quaternion.clone(),i:0,sounded:-1,focus:v(0,1.6,0),shake:0}
  $('film').hidden=false;$('hud').classList.add('filming')
  $('filmTitle').textContent=c.title
  $('filmStats').textContent=`第 ${c.game} 局  ${c.score.join(' : ')}　${c.shots} 拍 · ${c.seconds} 秒 · ${c.smashes} 次扣杀 · ${c.saves} 次扑救 · 最高 ${c.peak} km/h`
  $('skipFilm').disabled=false;$('skipFilm').textContent=manual?'返回结算':net().watching?'退出回放':'跳过回放 ▸▸'
  play('tap',.55,.22)
 }
 function stop(){
  if(!film)return
  const {saved,position,rotation,ball,spin,fov,manual}=film
  saved.forEach(({position,...p},i)=>{Object.assign(people[i],p);p.root.position.copy(position)})
  camera.position.copy(position);camera.quaternion.copy(rotation);camera.fov=fov;camera.updateProjectionMatrix()
  bird.position.copy(ball);bird.quaternion.copy(spin)
  film=null;$('film').hidden=true;$('hud').classList.remove('filming')
  if(manual){for(const p of people){pose(p,0);reachPose(p)}effects(.5);render()}
 }
 function skip(){
  if(!film)return
  if(film.manual||!net().active||net().watching)return stop()
  $('skipFilm').disabled=true
  net().send('skip',{game:film.c.game})
 }
 $('skipFilm').onclick=skip
 function sync(m){
  if(m.phase==='ready'&&!m.shot&&(clips.length||film)){const pending=buffer;reset();buffer=pending}
  if(m.paused&&film&&!film.manual)seen=film.c.game-1
  if(m.phase!=='between'||!m.score.includes(m.series.target)||m.paused){
   if(film&&(!film.manual||m.phase!=='end'))stop()
   return
  }
  const game=m.series.results.length,elapsed=13.1-m.delay
  if(!film&&elapsed>=0&&seen!==game&&clips[game-1]){
   seen=game;start(clips[game-1],false,elapsed)
  }
  if(film&&!film.manual){
   film.elapsed=Math.max(film.elapsed,elapsed)
   if(!net().watching)$('skipFilm').textContent=`跳过回放 (${m.votes?.filter(Boolean).length||0}/2)`
  }
 }
 function solo(game){if(game>seen&&clips[game-1]){seen=game;start(clips[game-1],false);return true}return false}
 function draw(dt){
  const a=film,{c}=a,frames=c.frames
  a.elapsed+=dt
  if(a.elapsed>=c.duration){if(!a.manual&&net().active&&!net().watching)skip();stop();return}
  $('filmFill').style.transform=`scaleX(${a.elapsed/c.duration})`
  while(a.i+1<frames.length&&frames[a.i+1].at<=a.elapsed)a.i++
  const l=frames[a.i],nextFrame=frames[a.i+1]
  const h=nextFrame&&!nextFrame.cut?nextFrame:l
  const u=h===l?0:(a.elapsed-l.at)/(h.at-l.at||1)
  const t=mix(l.t,h.t,u)
  if(a.elapsed>=c.duration-.6&&!a.landed){play('tap',.63,.26);a.landed=true}
  for(const [i,p] of people.entries()){
   const x=l.p[i],y=h.p[i]
   for(let j=2;j<fields.length;j++)p[fields[j]]=mix(x[j],y[j],u)
   p.s=i?-1:1;p.root.position.set(mix(x[0],y[0],u),0,mix(x[1],y[1],u));p.smash=!!x[fields.length]
   p.contact=x.at(-1)?v(...x.at(-1)):null
   pose(p,t+i*1.6);reachPose(p)
  }
  bird.position.set(...l.b).lerp(v(...h.b),u)
  if(h!==l){const axis=v(...l.b).sub(v(...h.b));if(axis.lengthSq()>1e-8)bird.quaternion.setFromUnitVectors(v(0,1,0),axis.normalize())}
  for(let j=a.sounded+1;j<=a.i;j++){
   const e=frames[j];if(!e.hit||a.elapsed-e.at>.25)continue
   const hard=e.hit==='smash';play(hard?'power':'tap',hard?.67:.83,hard?.84:.42);burst(v(...e.b),hard)
   if(hard||e.hit==='lunge')a.shake=.013
  }
  a.sounded=a.i;a.shake*=Math.exp(-dt*12)
  camera.position.set(...c.lens)
  const b=bird.position
  a.focus.lerp(v(b.x*.28,1.54+Math.max(0,b.y-2.4)*.42,b.z*.29),1-Math.exp(-dt*5))
  camera.lookAt(a.focus);camera.rotateZ(a.shake*Math.sin(t*93))
  // Fit the shuttle and both players inside the letterbox even in portrait mode.
  camera.updateMatrixWorld()
  let extent=.34
  for(const target of [b,...people.flatMap(p=>[p.root.position,p.root.position.clone().setY(2.55)])]){
   const q=target.clone().applyMatrix4(camera.matrixWorldInverse)
   extent=Math.max(extent,Math.abs(q.x)/(-q.z*camera.aspect*.89),Math.abs(q.y)/(-q.z*.81))
  }
  const fov=Math.atan(extent)*360/Math.PI
  camera.fov=a.lastFov=Math.max(fov,mix(a.lastFov||fov,fov,1-Math.exp(-dt*3)))
  camera.updateProjectionMatrix();wind(dt*.6,t);effects(dt);render()
 }
 reset()
 return {watch,next,reconnect,audience,liveCamera,store,capture,reset,stop,draw,sync,solo,queue,drain,skip,hit(){shot++},get active(){return !!film}}
}
