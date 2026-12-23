import {broadcast} from './broadcast.js'
import {isTouch,touchInput} from './touch.js'
import {lobby} from './lobby.js'
import seriesRules from './series.cjs'
import physicsCore from './physics.cjs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
const $=id=>document.getElementById(id)
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const PI=Math.PI,{sin,cos,min,max,abs,hypot,exp}=Math
const clamp=(a,b,c)=>max(b,min(a,c)),mix=(a,b,t)=>a+(b-a)*t,rand=(a,b)=>mix(a,b,Math.random())
async function launch(){
const r=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:"high-performance"})
r.shadowMap.enabled=true
r.shadowMap.type=T.PCFSoftShadowMap
document.body.prepend(r.domElement)
const scene=new T.Scene(), camera=new T.PerspectiveCamera(44,1,.06,360)
function fitFov(fov){
 const halfWidth=isTouch()&&camera.aspect<.8 ? .505 : .57
 return Math.max(fov,2*Math.atan(halfWidth/camera.aspect)*180/PI)
}
function resize(){
 camera.aspect=innerWidth/innerHeight
 camera.fov=fitFov(43)
 camera.updateProjectionMatrix()
 r.setPixelRatio(Math.min(devicePixelRatio,isTouch()?1.65:1.55,(isTouch()?1480:2200)/Math.max(innerWidth,innerHeight)))
 r.setSize(innerWidth,innerHeight)
}
resize()
window.addEventListener('resize',()=>{
 resize()
 if($('load').hidden){track(0);r.render(scene,camera)}
})
scene.fog=new T.FogExp2(0xffa279,.023)
if(!window.DecompressionStream)throw Error('请用新版 Safari 或 Chrome 打开游戏')
const raw=atob(court),bin=new Uint8Array(raw.length)
for(let i=0;i<raw.length;i++)bin[i]=raw.charCodeAt(i)
const bytes=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
const model=(await new GLTFLoader().parseAsync(bytes,'')).scene
scene.add(model)
const obj=name=>model.getObjectByName(name)
const sun=new T.DirectionalLight(0xffdfac,2.05)
sun.position.set(6,9,-7)
sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10,near:.1,far:34})
const shadowSize=isTouch()?1024:2048
sun.shadow.mapSize.set(shadowSize,shadowSize)
sun.shadow.bias=-.00029;sun.shadow.normalBias=.015;sun.shadow.radius=2
scene.add(sun,new T.HemisphereLight(0xffedff,0xffad9e,1.91))
const fill=new T.DirectionalLight(0xb3dcff,.86)
fill.position.set(-4,6,4);scene.add(fill)
const basic=(color,opts={})=>new T.MeshBasicMaterial({color,...opts})
const lit=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
const matte=new T.MeshLambertMaterial({vertexColors:true})
matte.onBeforeCompile=shader=>{
 shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
  float rim = pow(1.0-max(0.,dot(normalize(vViewPosition),normal)),3.0);
  outgoingLight += vec3(.63,.32,.16)*rim*max(0.0,normal.y*.75+normal.x*.38);
  #include <opaque_fragment>`)
}
const free=basic(0xffffff,{vertexColors:true,side:T.DoubleSide,fog:false})
model.traverse(o=>{
 if(!o.isMesh)return
 const n=o.name
 o.castShadow=!/Shade|Sky|Mountains|Court|MeshNet|Swifts|Fallen|Spark|Halo|Blossom/.test(n)
 o.receiveShadow=!/Net|Blossom|Shade|Sky|Fallen/.test(n)
 if(n==='Sky'||n==='Shade')o.material=basic(0xffffff,{map:o.material.map,fog:false})
 else if(/Mountains|Swifts|Birdie|Blossom/.test(n))o.material=free
 else o.material=/Cherry|Temple|Fallen/.test(n)?lit:matte
})
// Only clip foreground scenery, never the court, players or their shadows.
// A low sideline camera sits outside the terrace rail and cherry trees.
r.localClippingEnabled=true
const foreground=new T.Plane(v(0,1,0),100)
const trees=Array.from({length:6},(_,i)=>obj('Cherry'+i)).filter(Boolean).map(mesh=>({mesh,center:new T.Box3().setFromObject(mesh).getCenter(v())}))
for(const name of ['Vermilion','Lanterns']){
 const mesh=obj(name);if(!mesh)continue
 mesh.material=mesh.material.clone();mesh.material.clippingPlanes=[foreground]
}
// Continue Blender's upper sky in tall and narrow viewports.
const sky=obj('Sky')
sky.frustumCulled=false
sky.material.map.wrapT=T.ClampToEdgeWrapping
sky.material.map.wrapS=T.MirroredRepeatWrapping
sky.material.map.needsUpdate=true
sky.material.onBeforeCompile=shader=>{
 shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
  #include <begin_vertex>
  transformed.x *= 3.0;
  vMapUv.x = (vMapUv.x - .5) * 3.0 + .5;
  float offsetY = position.y > 49.0 ? 198.0 : -180.0;
  transformed.y += offsetY;
  vMapUv.y -= offsetY / 80.0;`)
 shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
  #include <map_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.14,.08,.19), smoothstep(.75,1.04,vMapUv.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.04,.05,.17), 1.0-smoothstep(-.04,.06,vMapUv.y));`)
}
scene.background=new T.Color(0x384378)
const ground=obj('Court')
ground.scale.set(1.18,1,1.20)
ground.material=matte.clone()
const grainTex=await new T.TextureLoader().loadAsync(grain)
grainTex.wrapS=grainTex.wrapT=T.RepeatWrapping
grainTex.repeat.set(.4,.4)
ground.material.map=grainTex
const pos=ground.geometry.attributes.position
const uv=new Float32Array(pos.count*2)
for(let i=0;i<pos.count;i++){uv[i*2]=pos.getX(i);uv[i*2+1]=pos.getZ(i)}
ground.geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
const template=obj('Shade');template.visible=false
function shade(color,alpha){
 const o=template.clone();o.visible=true;scene.add(o)
 o.material=basic(color,{map:template.material.map,transparent:true,opacity:alpha,depthWrite:false})
 return o
}
const lights=[]
function gleam(x,y,z,width,height,alpha,c){
 const o=shade(c,alpha)
 o.material.blending=T.AdditiveBlending
 o.position.set(x,y,z);o.scale.set(width,1,height);lights.push(o)
}
for(const s of [-1,1]){
 for(const z of [-7.5,-4,.13,3,6])gleam(s*4.76,.49,z,1.32,1.58,.36,0xff8628)
 for(const z of [4,-2,-8.6])gleam(s*4.77,3.1,z,1.93,1.95,.38,0xff861f)
 for(const j of [0,1])for(const t of [.25,.5,.75]){
   gleam(s*5.16,3.399-.54*sin(PI*t),4-6*j-(6+.6*j)*t,1.71,1.69,.34,0xff912e)
 }
}
gleam(8.28,10.06,-69,27,27,.24,0xffad59)
// The original backdrop was painted for one baseline. Turn the distant layers
// together for reverse and sideline shots so the edge of the sky never enters view.
const backdrop=new T.Group();scene.add(backdrop)
const ridges=obj('Mountains')
for(const layer of [sky,ridges,lights.at(-1)])backdrop.attach(layer)
const h=obj('Halo'),spark=obj('Spark')
h.visible=spark.visible=false
function ring(color){
 let o=h.clone();o.material=basic(color,{transparent:true,opacity:.92,depthWrite:false});o.visible=true;scene.add(o);return o
}
const land=ring(0xffdd62),inner=ring(0xfff9b1)
const bird=obj('Birdie'),shadow=shade(0x162235,.67)
function player(tag,s){
 const p={tag,s,root:obj(tag),part:k=>obj(tag+k),speed:0,step:0,swing:0,vx:0,vz:0,ax:0,az:0,smash:false,side:1,brake:0,lunge:0,lungeSlow:0,airborne:0,jumpT:0,jumpDur:.62,charge:0,smashCharge:0,moveYaw:0,prep:0,preJump:0,whiffCd:0,sw:null,stamina:100,rest:0}
 p.body=p.part('Body');p.head=p.part('Head');p.bat=p.part('Bat')
 p.ao=shade(0x0a1934,.57);p.ao.scale.set(1.72,1,1.12)
 p.chargeRing=ring(0xffd567);p.chargeRing.visible=false
 return p
}
const kai=player('Kai',1),rin=player('Rin',-1)
let me=kai,bot=rin
function pose(p,t,isServe=false){
 const u=p.swing, run=clamp(p.speed/5.4,0,1.15)
 const fwd=-p.vz*p.s, lat=p.vx*p.s
 const backpedal=fwd<-.45&&abs(fwd)>abs(lat)*.8
 const strideDir=backpedal?-1:1
 // Turn lower body smoothly into the actual travel direction so legs walk/run forward-back like a real human (never sliding sideways!)
 const targetYaw=run>.08?clamp(Math.atan2(lat,backpedal?-fwd:max(.35,fwd)),-1.22,1.22):0
 p.moveYaw=(p.moveYaw||0)+(targetYaw-(p.moveYaw||0))*.18
 const ch=clamp(p.charge||0,0,1)
 const sCh=clamp(p.smashCharge||0,0,1)
 const pr=clamp(p.prep||0,0,1)
 const pj=clamp(p.preJump||0,0,1)
 const load=sin(PI*.5*clamp(u*1.25,0,1))
 const whip=sin(PI*clamp(1-u,0,1))
 // Independent jump arc (p.jumpT: 0->1): rises FIRST on takeoff, hits at APEX, lands smoothly (never restarts on hit!)
 const jT=clamp(p.jumpT||0,0,1)
 const jumpFat=1-.18*physicsCore.fatigue(p)-.22*physicsCore.lactate(p)
 const jump=jT>0&&jT<1?(.30+.46*sCh)*jumpFat*sin(PI*Math.pow(jT,.72)):(pr*.05)
 // 2-phase "bow-draw & whip-snap" (拉弓一抽): bow while rising (jT < .42), whip-snap on contact/apex
 const bow=(jT>0&&jT<.55?sin(PI*clamp(jT/.46,0,1))*(1+.45*sCh):0)+pr*.35
 const snap=p.smash&&u>0?sin(PI*clamp((1-u)*1.35,0,1))*(1+.4*sCh):0
 const lung=sin(PI*.5*clamp(p.lunge||0,0,1))
 const brk=clamp((p.brake||0)*4.2,0,1)
 const lean=.09+.17*run*strideDir-.14*brk+.34*ch+.52*lung-.36*bow+(p.smash?.48*snap:-.04*load)
 const bank=-clamp(lat*.032,-.16,.16)+lung*p.side*.20-bow*p.side*.10+snap*p.side*.16
 const twist=-.10+p.side*(load*.95-whip*.24+lung*.40)-ch*.22-p.side*bow*.45+p.side*snap*1.10
 const strideBounce=run>.08?.048*abs(sin(p.step))*run*(1-.65*ch):0
 const idleBreath=run<=.08?.011*sin(t*3.2):0
 const b=p.body
 // Deep, unmistakable crouch when holding K to charge (-0.36m drop, stays locked even while moving!)
 b.position.y=.792+idleBreath+strideBounce+jump-.05*brk-.36*ch-.30*lung
 // Counter-rotate upper body so torso & head stay facing the net while hips/legs face travel direction
 b.rotation.set(-lean,-p.moveYaw*.72+twist,bank)
 p.head.rotation.set(lean*.75-.03,-twist*.68-p.moveYaw*.22,-bank*.65)
 p.root.rotation.set(0,(p.s===1?0:PI)+p.root.position.x*.045*p.s+p.moveYaw,0)
 p.ao.position.copy(p.root.position);p.ao.position.y=.024
 p.ao.scale.set(1.72*(1-jump*.48+ch*.18+lung*.25),1,1.12*(1-jump*.48+ch*.18+lung*.35))
 if(p.chargeRing){
  p.chargeRing.visible=ch>.04
  if(p.chargeRing.visible){
   p.chargeRing.position.set(p.root.position.x,.045,p.root.position.z)
   p.chargeRing.scale.setScalar(.85+ch*.85)
   p.chargeRing.material.color.set(ch>=1?0x58f6c4:0xffd567)
   p.chargeRing.material.opacity=.45+ch*.5
  }
 }
 for(const s of [-1,1]){
  const S=s===1?'R':'L'
  const a=p.part(S+'Arm'),e=p.part(S+'Elbow'),hip=p.part(S+'Hip'),k=p.part(S+'Knee'),f=p.part(S+'Foot')
  const ph=p.step+(s===1?0:PI)
  const sw=sin(ph), cs=cos(ph)
  // Natural human walking/running cycle: alternating forward hip swing + knee bend on swing leg, straighter push-off on stance leg
  const swingPhase=max(0,sw*strideDir)*run
  const pushPhase=min(0,sw*strideDir)*run
  let kneeBend=.26+swingPhase*.98+.22*brk+1.15*ch+.45*jump
  let hipX=.08+kneeBend*.45+sw*strideDir*.74*run+s*.04+.48*ch
  if(jump>.16){
   // Dramatic aerial bow-tuck while rising, then scissor kick on whip-snap
   const airAmt=clamp(jump*.95,0,1)
   kneeBend=mix(kneeBend,1.15+.25*bow,airAmt)
   hipX=mix(hipX,-.28*bow+.42*snap+(s===1?.18:-.18)*snap,airAmt)
  }
  if(lung>.02){
   const isLead=(s===1&&p.side>=0)||(s===-1&&p.side<0)
   if(isLead){hipX=mix(hipX,1.08,lung);kneeBend=mix(kneeBend,1.28,lung)}
   else{hipX=mix(hipX,-.58,lung);kneeBend=mix(kneeBend,.28,lung)}
  }
  // Keep hips aligned with walking direction (no sideways scissor/translation!)
  hip.rotation.set(hipX,0,s*(.12+.14*ch))
  k.rotation.x=-kneeBend
  const anklePitch=lean+kneeBend-hipX+(pushPhase*.32-max(0,cs)*.16*run)
  f.rotation.set(anklePitch,0,-s*.10)
  // Natural counter-swinging arms while walking/running
  a.rotation.set(.30-.65*sw*strideDir*run,0,s*.36)
  e.rotation.set(.92+.20*run,0,s*.16)
  if(s===1){
    // Fully extended athletic arm swing: open shoulder + nearly straight elbow through contact & follow-through
    a.rotation.z=.42+load*(p.smash?2.45+sCh*.35:1.55)+bow*.55-snap*.75+ch*1.25+lung*1.05
    a.rotation.x=.22+load*1.85-bow*.75+snap*1.55-ch*.65+lung*1.15-.22*sw*strideDir*run
    e.rotation.x=.28-load*.24+bow*.22-snap*.18+ch*.32-lung*.22
    e.rotation.z=.12+load*.18
    p.bat.rotation.set(-1.32-bow*.45+snap*.78-ch*.42+lung*.25,.28+p.side*.15,-1.28+load*.68+snap*.58)
  }else if(isServe){a.rotation.set(1.29,0,-.75);e.rotation.set(.42,0,.16)}
  else{
    // Off-hand opens wide for athletic wingspan & balance
    a.rotation.x+=load*(p.smash?.95:.52)+ch*1.05+bow*.85-snap*.55-lung*.45
    a.rotation.z-=load*(p.smash?.82:.48)+ch*.65+bow*.55+lung*.60
    e.rotation.x=.42-load*.25+snap*.25
  }
 }
}
function syncBall(){
 shadow.position.set(bird.position.x,.021,bird.position.z);shadow.scale.set(.41,1,.28)
}
const bl=obj('Blossom');bl.visible=false
const petals=Array.from({length:115},()=>{
 const o=bl.clone();scene.add(o);o.visible=true;o.position.set(rand(-7,7),rand(.1,8),rand(-11,7));o.scale.setScalar(rand(.41,1.26))
 return o
})
function wind(dt,t){
 petals.forEach((o,i)=>{
 o.position.y-=dt*(.28+i%7*.059);o.position.x+=dt*(.46+.35*sin(t*1.3+i))
 o.rotation.set(t+i,i+t*.62,t*.43+i);if(o.position.y<.03||o.position.x>7){o.position.y=rand(5,7.9);o.position.x=rand(-8,5)}
 })
}
camera.position.set(0,3.42,10.9);camera.lookAt(0,1.48,0)
$('load').hidden=true;$('hud').hidden=false


const bank={}
let ac,muted=false
function unlock(){
 if(!ac){
  ac=new AudioContext()
  for(const [name,a] of Object.entries(sounds)){
   const data=Uint8Array.from(atob(a),c=>c.charCodeAt(0))
   ac.decodeAudioData(data.buffer,buf=>bank[name]=buf)
  }
 }
 if(ac.state==='suspended')ac.resume()
}
function play(name,rate=1,gain=.46){
 if(muted||!ac)return
 if(!bank[name]){setTimeout(()=>{if(bank[name])play(name,rate,gain)},65);return}
 const s=ac.createBufferSource(),g=ac.createGain();s.buffer=bank[name];s.playbackRate.value=rate;g.gain.value=gain
 s.connect(g).connect(ac.destination);s.start()
}
function mute(){
 unlock();muted=!muted
 $('waves').src=muted?$('waves').dataset.off:$('waves').dataset.on
 if(!muted)play('tap')
}
const down=new Set(),swingKeys={Space:'auto',KeyJ:'clear',KeyK:'smash',KeyL:'drop'}
const controls=['ArrowUp','ArrowLeft','ArrowRight','ArrowDown','KeyW','KeyA','KeyS','KeyD',...Object.keys(swingKeys)]
const held=(...kk)=>kk.some(k=>down.has(k)||pad.keys.has(k))
const axis=()=>[Number(held('ArrowRight','KeyD'))-Number(held('ArrowLeft','KeyA')),Number(held('ArrowDown','KeyS'))-Number(held('ArrowUp','KeyW'))]
let clock=0,state,paused=false,server,scoreA=0,scoreB=0,rally=0,best=0,flight,queued='',queuedCharge=0,chargingK=false,buffer=0,delay=0,feedback=0,kick=0,freeze=0,manual=0,won=false,ended=false
const pad=touchInput({
 unlock,
 allowed:()=>!net?.watching&&!tv.active&&!net?.showing&&!paused&&!ended&&(state==='play'||state==='ready'),
 changed(code,released){
  if(code==='KeyK'&&state==='play'){
   chargingK=true;me.charge=0
   if(net.active)sendKeys(false,null,0,true)
   return
  }
  if(released==='KeyK'&&chargingK){
   const ch=me.charge||0,full=ch>=1
   chargingK=false;me.charge=0;staminaHUD()
   if(net.active){
    if(full){me.smashCharge=1;me.jumpDur=.58;me.jumpT=.001;me.airborne=me.jumpDur}
    sendKeys(true,'smash',full?1:0,false)
   }else if(state==='play'){
    startSwing(me,'smash',full?1:0)
   }
   return
  }
  if(net.active){
   if(code)prepareMatch(code==='KeyL')
   sendKeys(Boolean(code&&code!=='KeyK'))
  }else if(code)cmd(code)
 }
})
function clearControls(){down.clear();pad.clear()}
const mobileHelp='左手摇杆移动，左右控制击球方向\n按住挥拍辅助接球，滑到其他键切换球路'
const assistHint=()=>isTouch()?'按住挥拍辅助接球':'按住空格辅助接球　·　左右键控制方向'
const loc=p=>p.root.position
const people=[me,bot]
const glow=shade(0xffbe36,.39);glow.material.blending=T.AdditiveBlending;glow.material.depthWrite=false
const trail=Array.from({length:13},(_,i)=>{
 const o=spark.clone();o.material=basic(0xffea8b,{transparent:true,opacity:.79-i*.055,depthWrite:false});scene.add(o);return o
})
const shower=Array.from({length:28},()=>{
 const o=spark.clone();o.material=basic(0xffda61,{transparent:true});scene.add(o);return {o,vel:v(),life:0}
})
function burst(pos,hard){
 shower.forEach(({o,vel},i)=>{
   o.position.copy(pos);o.visible=true
   o.material.color.set(i%2?0xfff9ce:hard?0xff6844:0x67ffea)
   vel.set(rand(-1,1),rand(-1,1),rand(-1,1)).normalize().multiplyScalar(rand(.7,hard?5:3.3))
   o.quaternion.setFromUnitVectors(v(0,1,0),vel.clone().normalize())
   shower[i].life=rand(.11,.29)
 })
}
function showStamina(id,p){
 const bar=$(id),value=Math.floor(p.stamina??100)
 if(bar.value===value)return
 bar.value=value
 const fillPct=value<0?Math.min(100,Math.abs(value)*2):Math.max(0,value)
 bar.style.setProperty('--fill',fillPct+'%')
 bar.dataset.level=value<0?'over':value<20?'low':value<45?'mid':'high'
 bar.setAttribute('aria-valuenow',value)
 bar.parentElement.querySelector('strong').textContent=value<0?value+'% 乳酸过劳':value+'%'
}
function staminaHUD(){
 showStamina('energyA',me);showStamina('energyB',bot)
 const box=$('chargeBox')
 if(box){
  const ch=clamp(me.charge||0,0,1)
  const show=chargingK&&state==='play'&&ch>0
  box.hidden=!show
  if(show){
   const pct=Math.round(ch*100)
   box.classList.toggle('ready',ch>=1)
   $('chargeBar').style.setProperty('--cfill',pct+'%')
   $('chargeText').textContent=ch>=1?'已蓄满！':pct+'%'
  }
 }
}
const soloOptions={bestOf:1,target:7,ai:'normal'},roomOptions={bestOf:1,target:7}
let series
$('roomOptions').innerHTML=$('soloRules').innerHTML
$('roomOptions').querySelector('[aria-label="人机难度"]')?.remove()
const AI_LABELS={normal:'电脑',hard:'困难 AI',extreme:'极限 AI'}
function setupOptions(id,options){
 const buttons=$(id).querySelectorAll('button')
 function paint(){
  for(const b of buttons){
   const key=b.dataset.target?'target':b.dataset.ai?'ai':'bestOf'
   const val=key==='ai'?b.dataset.ai:Number(b.dataset[key])
   b.setAttribute('aria-pressed',options[key]===val)
  }
 }
 for(const b of buttons)b.onclick=()=>{
  const key=b.dataset.target?'target':b.dataset.ai?'ai':'bestOf'
  options[key]=key==='ai'?b.dataset.ai:Number(b.dataset[key]);paint();b.blur()
  if(id==='soloRules'){
   series=seriesRules.create(options)
   if(!net?.active){oppName=AI_LABELS[options.ai]||'电脑';$('opponent').textContent=$('energyOpponent').textContent=oppName}
   scoreboard()
  }
 }
 paint()
 return paint
}
setupOptions('soloRules',soloOptions)
const paintRoomOptions=setupOptions('roomOptions',roomOptions)
const formatName=()=> (series.bestOf===3?'三局两胜':'一局定胜负')+' · 先得 '+series.target+' 分'
const pairText=pair=>pair[index]+' : '+pair[1-index]
function resultText(){
 const scores=series.results.map(pairText).join('　')
 return (series.bestOf===3?'局分 '+pairText(series.wins)+'\n':'')+scores+'\n最长回合　'+best+' 拍'
}
function pointText(other){
 const gameOver=max(scoreA,scoreB)===series.target
 const label=gameOver&&series.bestOf===3?'赢下第 '+series.results.length+' 局':'得分'
 return (won?(net?.watching?myName:'你'):other)+label+'　'+scoreA+' : '+scoreB
}
function scoreboard(){
 $('soloRules').hidden=!!net?.active||state!=='ready'||scoreA+scoreB>0||series.results.length>0
 $('rule').textContent=series.bestOf===3?'三局两胜 · '+series.target+' 分\n局分　'+pairText(series.wins):'一局 · 先得 '+series.target+' 分'
 $('p1').textContent=scoreA;$('p2').textContent=scoreB
 $('serveA').style.visibility=server===me?'visible':'hidden';$('serveB').style.visibility=server===bot?'visible':'hidden'
 $('streak').hidden=rally<2
 $('streak').textContent='连续对打　'+rally+' 拍'
}
function info(t,seconds=.68){
 $('timing').hidden=false;$('timing').textContent=t;feedback=seconds
}
function nextGameLabel(){
 return series.bestOf===3&&!scoreA&&!scoreB?'第 '+(series.results.length+1)+' 局 · ':''
}
function prepare(){
 state='ready';flight=null;queued='';queuedCharge=0;chargingK=false;rally=0;manual=0;feedback=0;clearControls()
 const dir=((server===me?scoreA:scoreB)%2===0?1:-1)
 loc(me).set(dir*1.06,0,4.27);loc(bot).set(-dir*1.06,0,-4.35)
 for(const p of people)Object.assign(p,{swing:0,speed:0,vx:0,vz:0,ax:0,az:0,step:0,smash:false,brake:0,lunge:0,lungeSlow:0,airborne:0,jumpT:0,charge:0,smashCharge:0,moveYaw:0,prep:0,preJump:0,whiffCd:0,sw:null})
 $('note').hidden=$('timing').hidden=true;$('prompt').hidden=false
 $('serve').innerHTML=server===me?'<b>空格</b>'+nextGameLabel()+(scoreA+scoreB?'发高球':'发高球开局')+'　<b style="margin-left:.4em">L</b>发网前小球':'<b>空格</b>'+nextGameLabel()+'准备接发'
 scoreboard()
}
function restart(){
 tv.reset()
 series=seriesRules.create(soloOptions)
 resetBotAI()
 for(const p of people)Object.assign(p,{stamina:100,rest:0,brake:0,lunge:0,lungeSlow:0})
 staminaHUD()
 scoreA=scoreB=best=0;server=me;paused=ended=false;freeze=kick=0
 $('result').hidden=true;prepare()
}
function dialog(){
 $('archive').hidden=!ended
 $('headline').textContent=ended?(won?'你赢了！':oppName+'获胜'):'比赛暂停'
 $('details').textContent=ended?resultText():(isTouch()?mobileHelp:'按住空格可辅助跑位和回球\n方向键或 WASD 移动，击球时左右瞄准\nJ 高远球　 长按 K 蓄力跳杀（松开起跳）　 L 吊球')+'\n'+formatName()
 if(!ended)$('details').append(document.createElement('br'),'真实挥拍时机判定（按键即挥拍，空拍会挥空） · 跳杀滞空锁定惯性 · 45% 以上满状态，低体/乳酸影响爆发与弹跳')
 $('resume').textContent=ended?(series.bestOf===3?'再来一场':'再来一局'):'继续比赛'
 $('reset').hidden=ended;$('result').hidden=false
}
function togglePause(){
 if(ended)return
 paused=!paused;clearControls();queued=''
 if(paused)dialog();else $('result').hidden=true
}
function point(winner,why){
 people.forEach(physicsCore.finishPoint)
 server=winner;won=winner===me
 if(won)scoreA++;else scoreB++
 const gameOver=seriesRules.record(series,[scoreA,scoreB])
 state='between';delay=gameOver ? .95 : 1.55;feedback=0
 tv.capture(state,series,[scoreA,scoreB],rally,flight)
 scoreboard();$('timing').hidden=true;$('note').hidden=false
 $('note').textContent=pointText('电脑')
 $('note').style.color=won?'#fff5b5':'#fff'
 if(why)info(why,1.4)
 play(won?(scoreA===series.target?'win':'point'):'loss')
 if(won)burst(bird.position,true)
}
function aim(p,kind,serve,behind=false,override=null){
 const x=loc(p).x
 if(serve){
  const short=kind==='serve_short'
  return v(-Math.sign(x)*rand(short?.65:.95,short?1.55:1.95),.055,-p.s*(short?rand(2.05,2.75):rand(5.1,6.8)))
 }
 if(override&&kind!=='lunge'&&!behind)return v(override.tx,.05,override.tz)
 let [dx,dz]=axis()
 let tx
 if(p===me)tx=dx?dx*2.82:clamp(-loc(bot).x*1.22+rand(-.85,.85),-2.85,2.85)
 else tx=(Math.random()<.7?-Math.sign(loc(me).x||1):Math.random()<.5?1:-1)*rand(kind==='clear'?.8:1.85,2.95)
 // Contact-point quality: lunge/dive or behind-the-head drops return depth cleanly (no fatigue slowdown!)
 let d=kind==='lunge'?rand(2.6,4.1):kind==='drop'?rand(1.15,2.15):kind==='smash'?rand(3.9,6.2):behind?rand(3.1,4.5):rand(6.35,7.68)
 if(kind==='lunge')tx=clamp(tx*.65+rand(-.45,.45),-2.45,2.45)
 return v(tx,.05,-p.s*clamp(d+(p===me&&kind!=='lunge'&&!behind?dz*.42:0),.95,7.75))
}
function sample(f,u){
 const a=physicsCore.sample(f,u)
 return v(a.x,a.y,a.z)
}
function servePos(){
 const a=loc(server)
 return v(a.x-server.s*.62,1.175+sin(clock*3)*.012,a.z-server.s*.5)
}
function shoot(p,kind,serve=false,behind=false,override=null,charge=0,timingMul=1,timingLabel='',smashDive=false){
 const a=serve?servePos():bird.position.clone()
 const hard=kind==='smash'
 const b=aim(p,kind,serve,behind,override)
 const aiPace=soloOptions.ai==='extreme'?.95:soloOptions.ai==='hard'?1.01:1.12
 const f=physicsCore.strike(p,a,b,kind,p,p===me?1:aiPace,behind,charge,timingMul,smashDive)
 if(smashDive){
  // Visually dash-dive toward the shuttlecock on half-court anti-smash save!
  loc(p).x=clamp(mix(loc(p).x,a.x,.62),-3.55,3.55)
  loc(p).z=p.s*clamp(mix(loc(p).z*p.s,a.z*p.s,.52),.70,8.10)
 }
 f.wait=soloOptions.ai==='extreme'?0:soloOptions.ai==='hard'?.07:rand(.15,.285)+(hard?.122:0)+min(.28,rally*.018)
 f.err=soloOptions.ai==='extreme'?rand(-.03,.03):soloOptions.ai==='hard'?rand(-.14,.14):rand(-.19,.19)
 f.reply=Math.random()
 flight=f;state='play';p.smash=hard;p.swing=1;p.side=Math.sign((a.x-loc(p).x)*p.s||1)
 p.contact=a.clone()
 bird.position.copy(a)
 const ch=hard?clamp(charge||0,0,1):0
 // Only jump when fully charged (ch >= 1)
 if(hard&&ch>=1&&(p.jumpT<=0||p.jumpT>=1)){p.jumpDur=.44+.16*ch;p.jumpT=.001;p.airborne=p.jumpDur}
 kick=hard?(.09+.11*ch)*f.power:.012;freeze=hard?.022+.018*ch:.008
 p.prep=0;p.preJump=0
 $('prompt').hidden=true
 queued='';queuedCharge=0;buffer=0;manual=.085
 burst(a,hard)
 play(hard?'power':'tap',hard?rand(.78,.88)*(1-.1*ch):p===me?rand(.96,1.08):rand(1.1,1.19),min(.95,(p===me?(hard?.78:.61):.42)*f.power))
 if(!serve)rally++
 tv.hit();tv.capture(state,series,[scoreA,scoreB],rally,f)
 best=max(best,rally)
 scoreboard()
 if(!serve&&p===me){
  const base=smashDive?'极限飞身扑杀！(-20体)':kind==='lunge'?'飞身扑救！(-20体)':behind?(kind==='clear'?'后仰被动 · 回球偏浅':'击球偏晚 · 杀球无力'):hard&&ch>=.75?'满蓄力飞天扣杀！':hard&&ch>=.25?'蓄力起跳扣杀！':({clear:'高远球',drop:'吊球',smash:'扣杀！'})[kind]
  const label=timingLabel&&kind!=='lunge'&&!behind?base+' · '+timingLabel:base
  info(label,kind==='lunge'||behind||ch>=.25?.72:.47)
 }
 if(serve)info(kind==='serve_short'?'网前发球！':assistHint(),1.26)
}
function startSwing(p,kind,charge=0){
 if((p.whiffCd||0)>0||(p.sw&&!p.sw.hit))return
 const isSmash=kind==='smash'
 const ch=isSmash?clamp(charge||0,0,1):0
 const fullJump=isSmash&&ch>=1
 p.smash=isSmash;p.smashCharge=fullJump?1:0
 p.side=Math.sign(((bird.position.x-loc(p).x)*p.s)||1)
 p.contact=bird.position.clone()
 if(fullJump){
  // Fully charged -> Jump FIRST, lock air inertia, strike at apex!
  p.jumpDur=.58
  p.jumpT=.001
  p.airborne=p.jumpDur
  p.swing=0
  p.sw={kind:'smash',charge:1,elapsed:0,lead:.10,dur:.42,hit:false}
 }else{
  // Not fully charged -> standing swing (no jump!)
  p.swing=1
  p.sw={kind,charge:0,elapsed:0,lead:.015,dur:.20,hit:false}
 }
 play('tap',fullJump?.82:1.22,.16)
}
function startBall(short=false){
 if(state!=='ready')return
 const isShort=short||(server===bot&&Math.random()<.35)
 shoot(server,isShort?'serve_short':'serve',true)
}
function cmd(code){
 if(state==='ready'){startBall(code==='KeyL'||(code==='Space'&&held('KeyW','ArrowUp')));return}
 if(state!=='play')return
 const k=swingKeys[code]
 if(k&&k!=='smash')startSwing(me,k,0)
}
// Each browser plays from its own baseline. Seat two rotates the court by 180 degrees.
let net,index=0,sign=1,snap=null,received=0,previous=null,prevShot=-1
function chooseSide(i){
 index=i;sign=i?-1:1
 me=i?rin:kai;bot=i?kai:rin
 me.s=1;bot.s=-1
 $('hud').classList.toggle('second',!!i)
}
let myName='你',oppName='电脑',netRtt=0,predManual=0
function applyNames(names){
 if(!Array.isArray(names)||names.length<2)return
 myName=names[index]||(net?.watching?'球员 1':'你');oppName=names[1-index]||(net?.watching?'球员 2':'对手')
 if($('selfName'))$('selfName').textContent=myName
 if($('energySelf'))$('energySelf').textContent=myName
 $('energyOpponent').textContent=$('opponent').textContent=oppName
}
function showPing(ms){
 netRtt=ms===null?0:ms
 const el=$('ping');if(!el)return
 if(ms===null||!net?.active){el.hidden=true;return}
 el.hidden=false;el.textContent=ms+' ms'
 el.dataset.level=ms>100?'high':ms>40?'mid':'low'
}
function initRooms(){
 restart()
 net=lobby({
  options:roomOptions,
  unlock,
  onPing:showPing,
  onNames:applyNames,onClip:tv.store,onAudience:tv.audience,
  stop(){clearControls();queued=''},
  begin(i,code,names){
   chooseSide(i);restart();tv.watch(net.watching)
   $('online').textContent='房间 '+code
   $('role').textContent=i?'P1':'P2'
   applyNames(names||[i?'对手':'你',i?'你':'对手'])
   $('soloRules').hidden=true
   $('leaveMatch').hidden=false
  },
  close(joined){
   if(!joined)return
   tv.reset();tv.watch(false);chooseSide(0);showPing(null)
   myName='你';oppName='电脑'
   if($('selfName'))$('selfName').textContent='你'
   if($('energySelf'))$('energySelf').textContent='你'
   $('online').textContent='联机 / 观战'
   $('energyOpponent').textContent=$('opponent').textContent='电脑';$('role').textContent='CPU'

   $('leaveMatch').hidden=true
   $('resume').disabled=$('serve').disabled=false
   snap=null;previous=null;prevShot=-1
   restart()
  },
  paired(){
   tv.reconnect();previous=null;prevShot=-1;snap=null
   clearControls();feedback=0
   $('timing').hidden=true
  },
  update:m=>net.watching?tv.queue(m):syncState(m)
 })
}
function orient(a){return v(a.x*sign,a.y||0,a.z*sign)}
function onlineDialog(m){
 $('archive').hidden=!ended
 const ready=ended?m.ready:m.resume
 const waiting=ready[index],other=ready[1-index]
 $('result').hidden=false
 $('headline').textContent=ended?(scoreA>scoreB?myName+' 赢了！':oppName+' 获胜'):'比赛暂停'
 $('details').textContent=(ended?resultText():formatName()+'\n'+(isTouch()?mobileHelp:'按住空格辅助接球，方向键移动\nJ 高远球　 K 扣杀　 L 吊球'))+'\n'+
  (waiting?'等待 '+oppName+' 确认…':other?(ended?oppName+' 想再来一局':oppName+' 已准备继续'):'双方确认后'+(ended?'重新开局':'继续比赛'))
 if(net.watching)$('details').textContent=ended?resultText():'等待双方继续比赛'
 $('reset').hidden=true
 $('resume').disabled=waiting
 $('resume').textContent=waiting?'已确认':ended?(series.bestOf===3?'再来一场':'再来一局'):'继续比赛'
}
function syncState(m){
 tv.sync(m)
 if(net.watching){
  const status=m.paused?'暂停':m.phase==='ready'?'等待发球':m.phase==='between'?'本分结束':m.rally+' 拍'
  $('liveInfo').textContent=status+' · 最高 '+(m.peak||0)+' km/h'
 }
 const mine=i=>i===index?me:bot
 const change=previous!==m.phase
 received=performance.now()
 if(m.names)applyNames(m.names)
 series=m.series
 snap=m;paused=m.paused;ended=m.phase==='end'
 m.players.forEach((p,i)=>{mine(i).stamina=p.stamina??100})
 staminaHUD()
 server=mine(m.server);scoreA=m.score[index];scoreB=m.score[1-index]
 rally=m.rally;best=m.best
 state=ended?'between':m.phase
 if(m.flight){
  const f=m.flight
  flight={power:1,...f,origin:orient(f.origin),dest:orient(f.dest),contact:orient(f.contact),vx0:(f.vx0||0)*sign,vz0:(f.vz0||0)*sign,by:mine(f.by)}
 }else flight=null
 if(paused||ended){
  clearControls();onlineDialog(m)
 }else $('result').hidden=true
 if(change||prevShot!==m.shot)scoreboard()
 $('prompt').hidden=state!=='ready'
 if(state==='ready'){
  if(change){clearControls();kick=0;feedback=0;$('timing').hidden=true}
  const waiting=m.ready[index]
  $('serve').disabled=waiting
  const safeName=oppName.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  $('serve').innerHTML=waiting?'已准备　·　等待 '+safeName:(server===me?'<b>空格</b>'+nextGameLabel()+'发高球 · <b>L</b>发小球':'<b>空格</b>'+nextGameLabel()+'准备接发')+(m.ready[1-index]?'　·　'+safeName+' 已就绪':'')
 }
 if(state==='play'&&m.shot!==prevShot&&prevShot!==-1){
  const hard=flight.kind==='smash',home=flight.by===me
  kick=hard?.074*flight.power:.014
  burst(flight.origin,hard)
  play(hard?'power':'tap',home?1:1.14,(home?.61:.36)*flight.power)
  if(!net.watching&&home&&flight.kind!=='serve')info(({clear:'高远球',drop:'吊球',smash:'扣杀！',lunge:'飞身扑救！'})[flight.kind]||'',.47)
  if(!net.watching&&flight.kind==='serve')info(assistHint(),.95)
 }
 $('note').hidden=m.phase!=='between'
 if(m.phase==='between'&&change){
  won=server===me
  $('note').textContent=pointText(oppName)
  $('note').style.color=won?'#fff5b5':'#fff'
  info('羽毛球落地',1.4)
  play(won?(scoreA===series.target?'win':'point'):'loss')
  if(won)burst(orient(m.ball),true)
 }
 if(change||paused){
  bird.position.copy(orient(m.ball))
  m.players.forEach((a,i)=>loc(mine(i)).copy(orient(a)))
 }
 previous=m.phase;prevShot=m.shot
}
function onlineFrame(dt,now){
 window.__srP2P?.tickHost?.(dt)
 if(!snap)return
 clock+=dt;feedback-=dt;kick*=exp(-dt*11)
 if(chargingK&&held('KeyK')&&state==='play'){me.charge=min(1,(me.charge||0)+dt/.36);staminaHUD()}
 for(const pl of people){if((pl.jumpT||0)>0){pl.jumpT+=dt/(pl.jumpDur||.62);if(pl.jumpT>=1)pl.jumpT=0}}
 if(feedback<=0)$('timing').hidden=true
 const isHost=Boolean(window.__srP2P?.isHost)
 const age=isHost?0:clamp((now-received)/1000,0,.15)
 const halfRtt=isHost||net.watching?0:clamp(netRtt/2000,0,.11)
 snap.players.forEach((a,i)=>{
  const p=i===index?me:bot
  const target=orient(a)
  const vx=a.vx*sign,vz=a.vz*sign
  if(net.watching){
   const next=tv.next(snap,now)
   const b=next?.players[i]||a, u=next?.alpha||0
   loc(p).lerp(target.lerp(orient(b),u),1-exp(-dt*58))
   Object.assign(p,{vx,vz,side:a.side,smash:a.smash,contact:a.contact?orient(a.contact):null})
   for(const k of ['speed','step','lunge','charge','smashCharge','swing','jumpT'])p[k]=mix(a[k]||0,b[k]||0,u)
   return
  }
  if(i===index&&state==='play'&&!paused){
   if(isHost){
    // Host runs authoritative simulation frame-locked in rAF: direct zero-rubberband sync!
    loc(me).copy(target)
    Object.assign(me,{vx,vz,speed:a.speed,step:a.step,side:a.side,smash:a.smash,lunge:a.lunge||0,smashCharge:a.smashCharge||0,swing:a.swing,contact:a.contact?orient(a.contact):null})
   }else{
    // Guest / Relay client-side prediction matching exact 7.15 m/s physics
    let [mx,mz]=axis()
    if(mx||mz)predManual=.095
    predManual-=dt
    const assist=held('Space')&&predManual<=0
    if(assist&&flight){
     mx=flight.by===me?-loc(me).x:flight.contact.x-loc(me).x-.48
     mz=flight.by===me?4.15-loc(me).z:flight.contact.z-loc(me).z+.41
    }
    const spd=assist?(flight?.kind==='smash'?4.2:5.1):7.15
    physicsCore.move(me,loc(me),mx,mz,spd,dt)
    target.x+=vx*(age+halfRtt);target.z+=vz*(age+halfRtt)
    const err=hypot(target.x-loc(me).x,target.z-loc(me).z)
    if(err>1.4)loc(me).copy(target)
    else if(err>.04)loc(me).lerp(target,1-exp(-dt*(err>.45?16:8)))
    Object.assign(me,{side:a.side,smash:a.smash,lunge:a.lunge||0,smashCharge:a.smashCharge||0,swing:max(0,a.swing-age*(a.smash?2.65:2.84)),contact:a.contact?orient(a.contact):null})
   }
  }else{
   target.x+=vx*(age+halfRtt*.6);target.z+=vz*(age+halfRtt*.6)
   loc(p).lerp(target,1-exp(-dt*24))
   if(a.smash&&(a.smashCharge||0)>=1&&a.swing>.72&&!(p.jumpT>0)){p.jumpDur=.56;p.jumpT=.001}
   Object.assign(p,{vx,vz,speed:a.speed,side:a.side,lunge:a.lunge||0,charge:a.charge||0,smashCharge:a.smashCharge||0,step:a.step+age*a.speed*3.88,smash:a.smash,swing:max(0,a.swing-age*(a.smash?2.65:2.84)),contact:a.contact?orient(a.contact):null})
  }
 })
 if(state==='play'&&flight){
  // 球位补偿半程 RTT，使玩家看到的击球时机与服务端实时判定对齐
  const next=net.watching&&tv.next(snap,now)
  flight.age=next?mix(snap.flight.age,next.flight.age,next.alpha):min(flight.duration,snap.flight.age+age+halfRtt)
  const u=flight.age/flight.duration
  bird.position.copy(sample(flight,u))
  const up=sample(flight,u-.001).sub(bird.position).normalize()
  bird.quaternion.setFromUnitVectors(v(0,1,0),up);bird.rotateY(clock*24)
  if(!net.watching&&flight.by===bot&&flight.age>flight.hit-.19&&feedback<=0&&bird.position.y>.3)info('现在挥拍！',.1)
 }else if(state==='ready'){
  bird.position.copy(servePos());bird.rotation.set(.42,0,.28)
 }else bird.position.copy(orient(snap.ball))
}
function sendKeys(tap=false,overrideStroke=null,charge=0,charging=chargingK){
 if(net.watching||tv.active)return
 const [x,z]=axis()
 const stroke=overrideStroke||['KeyJ','KeyL','Space'].map(key=>held(key)&&swingKeys[key]).find(Boolean)||''
 net.send('input',{x,z,stroke,assist:held('Space'),tap,charge,charging:Boolean(charging)})
}
function confirmMatch(){
 unlock()
 if(!net.active)return ended?restart():togglePause()
 net.send(ended?'again':'resume')
}
function pauseMatch(){
 if(!net.active)return togglePause()
 if(!paused&&!ended)net.send('pause')
 else confirmMatch()
}
function prepareMatch(short=false){
 if(!snap||snap.phase!=='ready'||snap.ready[index])return
 net.send('ready',{serve:short?'short':'high'})
}
window.addEventListener('keydown',e=>{
 if(net.showing){
  if(e.code==='Escape'){e.preventDefault();net.leave()}
  return
 }
 if(tv.active||net.watching){
  if(e.repeat)return
  if(e.code==='KeyM')mute()
  if(tv.active&&['Space','Escape','Enter'].includes(e.code)){e.preventDefault();tv.skip()}
  else if(net.watching&&!tv.active){
   if(e.code==='KeyC')$('cameraMode').click()
   if(e.code==='Escape')net.leave()
  }
  return
 }
 if(!controls.includes(e.code)&&!['KeyM','Escape','Enter','KeyP'].includes(e.code))return
 e.preventDefault()
 if(e.repeat)return
 unlock()
 if(e.code==='KeyM'){mute();return}
 if(e.code==='Escape'||e.code==='KeyP'){if(!ended)pauseMatch();return}
 if(ended||paused){
  if(e.code==='Enter'||(ended&&e.code==='Space'))confirmMatch()
  return
 }
 down.add(e.code)
 if(e.code==='KeyK'&&state==='play'){
  chargingK=true;me.charge=0
  if(net.active)sendKeys(false,null,0,true)
  return
 }
 if(net.active){
  if(swingKeys[e.code])prepareMatch(e.code==='KeyL'||(e.code==='Space'&&held('KeyW','ArrowUp')))
  sendKeys(Boolean(swingKeys[e.code]))
 }else if(swingKeys[e.code])cmd(e.code)
})
window.addEventListener('keyup',e=>{
 const changed=down.delete(e.code)
 if(e.code==='KeyK'&&chargingK){
  const ch=me.charge||0
  const full=ch>=1
  chargingK=false;me.charge=0;staminaHUD()
  if(net.active&&!net.showing){
   if(full){me.smashCharge=1;me.jumpDur=.58;me.jumpT=.001;me.airborne=me.jumpDur}
   sendKeys(true,'smash',full?1:0,false)
  }else if(state==='play'){
   startSwing(me,'smash',full?1:0)
  }
  return
 }
 if(net.active&&changed&&!net.showing)sendKeys()
})
function releaseInput(){
 clearControls()
 queued=''
 if(net.active&&!net.showing)sendKeys()
}
window.addEventListener('orientationchange',releaseInput)
document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseInput()})
window.addEventListener('blur',()=>{
 clearControls()
 if(net.active){sendKeys();return}
 if(!paused&&state==='play'&&!net.showing)togglePause()
})
$('online').onclick=()=>{
 if(net.active)return pauseMatch()
 Object.assign(roomOptions,soloOptions)
 paintRoomOptions()
 net.open()
}
$('pause').onclick=pauseMatch;$('audio').onclick=mute
$('resume').onclick=confirmMatch
$('reset').onclick=restart
$('serve').onclick=()=>{unlock();net.active?prepareMatch():startBall()}

function move(p,x,z,speed,dt){
 physicsCore.move(p,loc(p),x,z,speed,dt)
}
// High-difficulty 1-Ply Minimax + MatchLearner AI (ported from bot_ai.mjs)
let botLearner={samples:0,zones:{LF:1,RF:1,LB:1,RB:1},ctx:{},tactics:{},rallyShots:[],recorded:-1}
function resetBotAI(){botLearner={samples:0,zones:{LF:1,RF:1,LB:1,RB:1},ctx:{},tactics:{},rallyShots:[],recorded:-1}}
function aiZone(x,z){return (x<0?'L':'R')+(z<3.45?'F':'B')}
function aiOppZone(z){return (z[0]==='L'?'R':'L')+(z[1]==='F'?'B':'F')}
function aiEstDur(stroke,dist){
 return stroke==='smash'?.21+dist*.020:stroke==='drop'?.34+dist*.030:.52+dist*.036
}
function chooseProShot(aiP,orb,huP,level){
 const isExt=level==='extreme'
 const oppSpd=7.15*.80
 const aPos=loc(aiP),hPos=loc(huP)
 const predX=clamp(hPos.x+huP.vx*.18,-3.55,3.55),predZ=clamp(hPos.z+huP.vz*.18,.70,8.10)
 const distToBall=hypot(orb.x-aPos.x,orb.z-aPos.z-.29)
 const stretched=aPos.z<-5.6||abs(aPos.x)>2.5
 const oppOutOfPos=abs(hPos.x)>1.65||hPos.z<2.35||hPos.z>6.2||(huP.lunge||0)>.15||(huP.stamina??100)<40
 const aiStam=aiP.stamina??100
 // Extreme AI reads open windows & shallow balls to unleash a lethal full-charge jump smash!
 const lethalWindow=isExt&&aiStam>=30&&orb.y>=1.78&&aPos.z>=-5.6&&distToBall<=1.32&&(oppOutOfPos||aPos.z>=-3.8||rally>=3)
 const canSmash=lethalWindow||(aiStam>=35&&orb.y>=(isExt?1.85:1.98)&&aPos.z>=(isExt?-5.5:-5.0)&&distToBall<=1.28&&!stretched)
 const cands=[]
 for(const ax of [-1,1]){
  const tx=ax*(isExt?2.94:2.82),s=ax<0?'L':'R'
  cands.push({key:'drop_'+s,zone:s+'F',stroke:'drop',tx,tz:1.25})
  cands.push({key:'clear_'+s,zone:s+'B',stroke:'clear',tx,tz:7.55})
  if(canSmash){
   cands.push({key:'smashF_'+s,zone:s+'F',stroke:'smash',tx,tz:3.95,lethal:lethalWindow})
   cands.push({key:'smashB_'+s,zone:s+'B',stroke:'smash',tx,tz:5.85,lethal:lethalWindow})
  }
 }
 let topZone='LF',topProb=.25,conf=0
 if(isExt&&botLearner.samples>=2){
  const z=botLearner.zones,tot=z.LF+z.RF+z.LB+z.RB
  for(const k of ['LF','RF','LB','RB']){const pr=z[k]/tot;if(pr>topProb){topProb=pr;topZone=k}}
  conf=min(.72,botLearner.samples/7)
 }
 const counterZ=aiOppZone(topZone)
 let bestC=cands[0],bestS=-1e9
 for(const c of cands){
  const d1=hypot(orb.x-c.tx,orb.z-c.tz),T1=aiEstDur(c.stroke,d1)
  const oppRun=hypot(c.tx-predX,c.tz-(predZ-.29))
  const isKill=oppRun>oppSpd*max(0,T1-.03)+1.28+.65
  const myEff=(isExt?7.35:6.45)*.80*.94
  const recX=clamp(c.tx*.12,-.40,.40),recZ=c.stroke==='drop'?-3.05:-3.60
  const recD=hypot(recX-aPos.x,recZ-aPos.z),recM=min(recD,myEff*max(0,T1*.75-.08))
  const r=recD>1e-4?recM/recD:1,aiX=aPos.x+(recX-aPos.x)*r,aiZ=aPos.z+(recZ-aPos.z)*r
  let worst=1e9
  for(const [rs,rx,rz] of [['drop',-2.85,-1.15],['drop',2.85,-1.15],['clear',-2.85,-7.55],['clear',2.85,-7.55]]){
   const T2=aiEstDur(rs,hypot(c.tx-rx,c.tz-rz))*.9
   const m=myEff*max(0,T2-.08)+1.28-hypot(rx-aiX,rz-.29-aiZ)
   if(m<worst)worst=m
  }
  let sc=oppRun/max(.22,T1)
  if(isKill&&worst>=.10)sc+=55
  else if(worst<.55)sc-=28+(.55-worst)*22
  else{
   sc+=min(worst,2.4)*.58
   if(isExt&&conf>=.25&&topProb>=.35){
    if(c.zone===counterZ)sc+=topProb*conf*2.6
    else if(c.zone===topZone)sc-=topProb*conf*1.4
   }
  }
  // Rally rhythm: build intense rallies on shot 1, then ruthlessly punish openings with lethal jump smashes!
  if(c.stroke==='smash'){
   if(rally<=1&&!isKill)sc-=3.2
   else if(c.lethal&&oppRun>=2.2)sc+=8.5+(oppOutOfPos?6.5:0)
   else if(oppRun<2.2)sc-=18
  }
  if(stretched&&c.stroke==='clear')sc+=1.4
  if(Math.sign(c.tx)!==Math.sign(predX||1))sc+=.85
  if(predZ<3.2&&c.stroke==='clear')sc+=1.2
  if(predZ>5.6&&c.stroke==='drop')sc+=1.4
  if(sc>bestS){bestS=sc;bestC=c}
 }
 return bestC
}
function actions(dt){
 const f=flight,receive=f.by===bot
 const a=loc(me),b=loc(bot)
 let [dx,dz]=axis()
 if(dx||dz)manual=.095
 manual-=dt
 const auto=held('Space')||queued==='auto'
 if(!dx&&!dz&&manual<=0&&auto){
  if(receive){dx=f.contact.x-a.x-.48;dz=f.contact.z-a.z+.41}
  else{dx=-a.x;dz=4.15-a.z}
 }
 move(me,dx,dz,auto&&manual<=0?(f.kind==='smash'?4.2:5.1):7.15,dt)
 const aiLv=soloOptions.ai||'normal'
 if(aiLv==='normal'){
  const target=!receive&&f.age>=f.wait?f.contact:v(0,0,-4.25)
  move(bot,target.x-b.x+.35+f.err,target.z-b.z-.34,receive?3.6:4.1,dt)
 }else{
  const isExt=aiLv==='extreme'
  const homeX=clamp(f.dest.x*.14,-.45,.45),homeZ=f.kind==='drop'?-3.05:(isExt?-3.55:-3.70)
  const tx=!receive&&f.age>=f.wait?clamp(f.contact.x+f.err,-3.55,3.55):homeX
  const tz=!receive&&f.age>=f.wait?clamp(f.contact.z-.29+f.err,-8.10,-.70):homeZ
  move(bot,tx-b.x,tz-b.z,isExt?7.35:6.45,dt)
  // Extreme AI pre-jump telegraph ~0.22s before unleashing a lethal overhead jump smash!
  if(isExt&&!receive&&f.hit-f.age<.22&&f.hit-f.age>.06&&f.contact.y>=1.85&&f.contact.z>-5.5&&(bot.stamina??100)>=30&&hypot(f.contact.x-b.x,f.contact.z-b.z)<1.25&&!bot.jumpT&&rally>=2){
   bot.smashCharge=1;bot.jumpDur=.56;bot.jumpT=.001;bot.airborne=.56
   info('极限 AI 蓄力暴扣！',.55)
  }
  if(!receive&&f.age>=f.hit*.55&&botLearner.recorded!==rally){
   botLearner.recorded=rally;botLearner.samples++;botLearner.zones[aiZone(a.x,a.z)]++
  }
 }
 // Advance active physical swing window for player (real timing-based hit / whiff!)
 if(me.sw){
  me.sw.elapsed+=dt
  if(me.sw.elapsed>=me.sw.dur){
   if(!me.sw.hit){me.whiffCd=.16;if(receive)info('挥空！',.38)}
   me.sw=null
  }
 }
 const p=receive?me:bot
 const orb=bird.position
 const reach=hypot(orb.x-loc(p).x,orb.z-loc(p).z+p.s*.29)
 const lac=physicsCore.lactate(p)
 const behind=(orb.z-loc(p).z)*p.s>.26
 const lungeThresh=1.28*(1-.10*lac)
 if(receive){
   const sw=me.sw
   const isSmashSw=sw&&sw.kind==='smash'
   const vsSmash=f.kind==='smash'
   const canDive=vsSmash&&(me.stamina??100)>20&&!isSmashSw
   // Larger anti-smash receive & dive range; dive costs 20 stamina when stamina > 20
   const maxReach=(canDive?3.85:vsSmash&&!isSmashSw?1.75:isSmashSw?1.34:sw&&sw.kind==='auto'?1.36:1.48)*(1-.12*lac)
   const yMax=isSmashSw?3.35:2.85,yMin=isSmashSw?1.32:.20
   if(!chargingK&&!sw&&reach<maxReach&&orb.z*p.s>=.25&&orb.y<=yMax&&orb.y>=yMin&&feedback<=0){
    info(canDive&&reach>lungeThresh?'半场飞身扑杀！(-20体)':reach>lungeThresh?'飞身扑救！(-20体)':'挥拍时机！',.10)
   }
   if(sw&&!sw.hit&&sw.elapsed>=sw.lead&&sw.elapsed<=sw.dur&&orb.z*p.s>=.25&&orb.y<=yMax&&orb.y>=yMin&&reach<=maxReach){
    sw.hit=true
    const mid=(sw.lead+sw.dur)*.5,half=(sw.dur-sw.lead)*.5
    const normErr=abs(sw.elapsed-mid)/max(.01,half)
    const timingMul=normErr<=.52?1.04:.88
    const timingLabel=normErr<=.45?'完美时机':sw.elapsed<mid?'略早':'略晚'
    const smashDive=canDive&&reach>lungeThresh
    let kind=(reach>lungeThresh&&!isSmashSw)?'lunge':(sw.kind==='auto'?physicsCore.autoStroke(me,orb.y,reach,rally):sw.kind)
    if(kind==='smash'&&orb.y<1.42)kind='clear'
    shoot(me,kind,false,behind,null,kind==='smash'?sw.charge:0,timingMul,timingLabel,smashDive)
   }
 }else if(orb.z*p.s>=.28&&orb.y<=2.85&&orb.y>=.20&&f.age>=f.hit-(aiLv==='normal'?.064:.125)&&reach<(f.kind==='smash'&&aiLv!=='normal'&&(bot.stamina??100)>20?(aiLv==='extreme'?3.45:2.85):(aiLv==='normal'?1.18:aiLv==='hard'?1.42:1.50))*(1-.12*lac)&&f.age>=f.wait){
   const aiSmashDive=f.kind==='smash'&&(bot.stamina??100)>20&&reach>lungeThresh
   if(aiLv==='normal'){
    let kind=reach>lungeThresh?'lunge':(f.kind!=='serve'&&f.reply<.26&&orb.y>=1.69?'smash':f.reply>.70?'drop':'clear')
    shoot(bot,kind,false,behind,null,0,1,'',aiSmashDive)
   }else{
    const bestShot=chooseProShot(bot,orb,me,aiLv)
    let kind=reach>lungeThresh?'lunge':bestShot.stroke
    if(kind==='smash'&&orb.y<1.48)kind='clear'
    const isLethal=kind==='smash'&&(bestShot.lethal||(aiLv==='extreme'&&(bot.stamina??100)>=30))
    const aiCharge=isLethal?1:(kind==='smash'&&(bot.stamina??100)>=40&&Math.random()<.65?1:0)
    const aiTiming=isLethal?1.12:1.05
    if(isLethal&&aiLv==='extreme')info('极限 AI 绝杀暴扣！',.65)
    shoot(bot,kind,false,behind,bestShot,aiCharge,aiTiming,'',aiSmashDive)
   }
 }
}
function physics(dt){
 clock+=dt;feedback-=dt
 if(chargingK&&held('KeyK')&&state==='play'){
  me.charge=min(1,(me.charge||0)+dt/.36)
 }
 if(feedback<=0)$('timing').hidden=true
 kick*=exp(-dt*11)
 for(const p of people){
  p.swing=max(0,p.swing-dt*(p.smash?2.65:2.84))
  // Advance independent jump arc smoothly from takeoff (0) -> apex (~0.45) -> landing (1)
  if((p.jumpT||0)>0){
   p.jumpT+=dt/(p.jumpDur||.62)
   if(p.jumpT>=1)p.jumpT=0
  }
  // Smooth pre-contact wind-up (prep) before shuttle arrives
  const incoming=state==='play'&&flight&&flight.by!==p
  const timeToHit=incoming?flight.hit-flight.age:9
  const nearContact=incoming&&hypot(flight.contact.x-loc(p).x,flight.contact.z-loc(p).z)<2.1
  if(incoming&&nearContact&&timeToHit<.22&&timeToHit>-.04&&p.swing<=.05&&!p.jumpT){
   p.prep=min(1,(p.prep||0)+dt*6.5)
  }else{
   p.prep=max(0,(p.prep||0)-dt*7)
  }
 }
 if(state==='ready'){
  bird.position.copy(servePos());bird.rotation.set(.42,0,.28)
 }else if(state==='between'){
  for(const p of people)move(p,0,0,0,dt)
  delay-=dt
  if(delay<=0){
    if(tv.solo(series.results.length)){clearControls();return}
    if(seriesRules.complete(series)){ended=true;dialog();return}
    if(max(scoreA,scoreB)===series.target){
     scoreA=scoreB=0
     for(const p of people)p.stamina=100
    }
    prepare()
  }
 }else{
  const f=flight
  f.age+=dt
  const u=min(1,f.age/f.duration)
  const old=bird.position.clone()
  bird.position.copy(sample(f,u))
  const up=old.sub(bird.position).normalize()
  bird.quaternion.setFromUnitVectors(v(0,1,0),up);bird.rotateY(clock*24)
  if(u===1){point(f.by,'羽毛球落地');return}
  actions(dt)
 }
}

const downAxis=v(0,-1,0),upAxis=v(0,1,0)
function reachPose(p){
 if(p.swing<=.08||!p.contact)return
 let factor=clamp((p.swing-.08)/.62,0,1);factor=factor*factor*factor*(factor*(factor*6-15)+10)
 const shoulder=p.part('RArm'),elbow=p.part('RElbow')
 const world=o=>o.getWorldPosition(v())
 const direction=p.contact.clone().sub(world(shoulder))
 const aimArm=(o,d,axis)=>{
  const local=d.normalize().applyQuaternion(o.parent.getWorldQuaternion(new T.Quaternion()).invert())
  o.quaternion.slerp(new T.Quaternion().setFromUnitVectors(axis,local),factor)
 }
 const d=direction.clone().normalize()
 const bend=v(.22*p.s,-.14,.08*p.s).multiplyScalar(clamp(1.3-direction.length(),.08,1)*.55)
 aimArm(shoulder,d.clone().add(bend),downAxis)
 aimArm(elbow,d.clone().addScaledVector(bend,-.57),downAxis)
 aimArm(p.bat,p.contact.clone().sub(world(p.bat)),upAxis)
}
function effects(dt){
 const azimuth=Math.atan2(camera.position.x,camera.position.z)
 backdrop.rotation.y=tv.active||net?.watching?azimuth-.25*sin(azimuth):0
 ridges.scale.x=tv.active||net?.watching?1.85:1
 if(tv.active||net?.watching){
  foreground.normal.set(-camera.position.x,0,-camera.position.z).normalize()
  foreground.constant=1.8
 }else{foreground.normal.set(0,1,0);foreground.constant=100}
 for(const {mesh,center} of trees)mesh.visible=foreground.distanceToPoint(center)>0
 for(const o of lights){
  o.visible=o.parent===backdrop||foreground.distanceToPoint(o.position)>0
  o.quaternion.copy(camera.quaternion)
  if(o.parent===backdrop)o.quaternion.premultiply(backdrop.quaternion.clone().invert())
  o.rotateX(PI/2)
 }
 const live=state==='play'
 const f=flight
 land.visible=inner.visible=!net?.watching&&live&&f.by===bot
 if(land.visible){
   land.position.copy(f.contact);land.position.y=.034
   inner.position.copy(land.position);inner.position.y=.037
   const close=f.age>f.hit-.18
   const size=1+sin(clock*10)*.08
   land.scale.setScalar(size)
   inner.scale.setScalar(clamp(1-f.age/f.hit,.143,.94))
   land.material.color.set(close?0x91fffc:0xffdf76)
 }
 for(const [i,o] of trail.entries()){
  const age=f?f.age-(i+1)*.008*f.power:-1
  o.visible=live&&age>=0
  if(o.visible){
   o.position.copy(sample(f,age/f.duration))
   o.quaternion.copy(bird.quaternion)
   o.scale.set((1.42-i/10)*1.61,(1.42-i/10)*2.34,(1.42-i/10)*1.61);o.material.color.set(f.kind==='smash'?0xff7432:0xffef93)
  }
 }
 for(const q of shower){
  const o=q.o
  q.life-=dt;o.visible=q.life>0;if(!o.visible)continue
  o.position.addScaledVector(q.vel,dt);q.vel.y-=dt*2.3
  o.scale.set(.46,q.life*7,.46);o.material.opacity=min(1,q.life*6)
 }
 bird.scale.setScalar(tv.active?1.65:live?1.46:1.26)
 glow.visible=live||tv.active;glow.position.copy(bird.position)
 glow.quaternion.copy(camera.quaternion);glow.rotateX(PI/2);glow.scale.setScalar(.47)
 syncBall()
}
function track(dt){
 if(net?.watching)return tv.liveCamera(dt)
 const pos=loc(me)
 const playing=state!=='ready'
 const a=1-exp(-dt*4.7)
 const z=playing?max(14.2,pos.z+9.2):12.6
 const y=playing?5.05:4.35
 camera.position.x=mix(camera.position.x,playing?pos.x*.48:0,a)
 camera.position.y=mix(camera.position.y,y,a)
 camera.position.z=mix(camera.position.z,z,a)
 const up=playing?.34*max(0,bird.position.y-3.72):0
 const newFov=fitFov(playing?48:43)-kick*18
 camera.fov=mix(camera.fov,newFov,a);camera.updateProjectionMatrix()
 const portraitOffset=isTouch()&&camera.aspect<.8 ? .67 : 0
 camera.lookAt(playing?pos.x*.16:0,(playing?1.34:1.62)+up-portraitOffset,0)
 camera.rotateX(kick*.16*sin(clock*65));camera.rotateZ(kick*.069*cos(clock*47))
}
const tv=broadcast({camera,people,bird,pose,reachPose,play,burst,effects,wind,render:()=>r.render(scene,camera),net:()=>net})
initRooms()
let last=performance.now()
function frame(now){
 const dt=clamp((now-last)/1000,0,.085);last=now
 requestAnimationFrame(frame)
 if(net.showing)return
 if(net.watching){tv.drain(now,syncState);if(!snap)return}
 if(tv.active){
  if(net.active&&!net.watching)window.__srP2P?.tickHost?.(dt)
  if(tv.active)tv.draw(dt)
  return
 }
 if(paused||ended)return
 if(freeze>0){freeze-=dt;return}
 let left=dt
 if(net.active)onlineFrame(dt,now)
 else {
  while(left>0&&!ended&&!tv.active){const step=min(left,1/120);physics(step);left-=step}
  if(state==='play')tv.capture(state,series,[scoreA,scoreB],rally,flight)
  staminaHUD()
 }
 if(tv.active)return
 for(const p of people){
  pose(p,clock+(p===me?0:1.6),state==='ready'&&server===p)
  reachPose(p)
 }
 wind(dt,clock);track(dt);effects(dt)
 r.render(scene,camera)
}
camera.position.set(0,3.82,11.1)
if(net.showing){physics(.001);for(const p of people)pose(p,0,p===me);effects(0);track(0);r.render(scene,camera)}
frame(last+1)
}
launch().catch(e=>{$('load').textContent=e.message;console.error(e)})
