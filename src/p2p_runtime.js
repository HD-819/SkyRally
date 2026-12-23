(function(){
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const mix=(a,b,u)=>a+(b-a)*u;
const rand=(a,b)=>a+(b-a)*Math.random();
const r2=(v)=>Math.round(v*100)/100;
const r3=(v)=>Math.round(v*1000)/1000;

const G=12.6,NET_H=1.66;
const SHOT_AERO={
  smash:{k:3.15,baseT:.233,perM:.0211,netClear:1.65,contactH:1.38},
  drop:{k:2.35,baseT:.34,perM:.030,netClear:1.72,contactH:1.48},
  clear:{k:1.88,baseT:.68,perM:.042,netClear:4.45,contactH:1.68},
  lunge:{k:2.02,baseT:.58,perM:.042,netClear:3.25,contactH:1.62},
  serve:{k:1.82,baseT:.88,perM:.034,netClear:3.85,contactH:1.65},
  serve_short:{k:2.25,baseT:.36,perM:.032,netClear:1.72,contactH:1.46}
};

function createSeries({target,bestOf}={}){return {target:[7,15,21].includes(target)?target:7,bestOf:bestOf===3?3:1,wins:[0,0],results:[]};}
function recordSeries(series,score){const w=score.indexOf(series.target);if(w<0)return false;series.results.push([...score]);series.wins[w]++;return true;}
function completeSeries(series){return series.wins.some(n=>n*2>series.bestOf);}
function evalAtTime(f,t){
  const k=f.k,em=(1-Math.exp(-k*t))/k,gk=f.g/k;
  return {x:f.origin.x+f.vx0*em,y:Math.max(.03,f.origin.y+(f.vy0+gk)*em-gk*t),z:f.origin.z+f.vz0*em};
}
function sample(f,u){return evalAtTime(f,clamp(u,0,1)*f.duration);}
function solveFlight(a,b,kind,by,pace=1,sweet=false,od=false){
  const spec=SHOT_AERO[kind]||SHOT_AERO.clear,dist=Math.hypot(a.x-b.x,a.z-b.z),k=spec.k,g=sweet&&kind!=='serve'&&kind!=='serve_short'?G*1.18:G;
  let duration=clamp((spec.baseT+dist*spec.perM)*pace,.24,4.2),vx0=0,vy0=0,vz0=0,tNet=duration*.4;
  for(let iter=0;iter<18;iter++){
    const E=(1-Math.exp(-k*duration))/k;
    vx0=(b.x-a.x)/E;vz0=(b.z-a.z)/E;vy0=(b.y-a.y+(g/k)*duration)/E-g/k;
    const ratio=(-a.z*k)/(vz0||1e-6);
    if(ratio>0&&ratio<.999){
      tNet=-Math.log(1-ratio)/k;
      const emNet=(1-Math.exp(-k*tNet))/k,yNet=a.y+(vy0+g/k)*emNet-(g/k)*tNet;
      if(yNet>=(sweet&&kind==='smash'?NET_H-.04:spec.netClear))break;
      duration+=.055;
    }else break;
  }
  if(od){
    duration=Math.min(4.8,duration/.3);
    const E=(1-Math.exp(-k*duration))/k;
    vx0=(b.x-a.x)/E;vz0=(b.z-a.z)/E;vy0=(b.y-a.y+(g/k)*duration)/E-g/k;
  }
  const f={origin:{x:a.x,y:a.y,z:a.z},dest:{x:b.x,y:b.y,z:b.z},k,g,vx0,vy0,vz0,age:0,by,kind,duration};
  const tStart=clamp(tNet+.03,.05,duration*.85),tEnd=duration*.97;
  let bestT=mix(tStart,tEnd,.58),bestErr=1e9;
  for(let i=0;i<=28;i++){
    const t=mix(tStart,tEnd,i/28),pos=evalAtTime(f,t),vy=(vy0+g/k)*Math.exp(-k*t)-g/k;
    const err=Math.abs(pos.y-spec.contactH)+(vy>0?.6:0);
    if(err<bestErr){bestErr=err;bestT=t;}
  }
  f.hit=bestT;f.contact=evalAtTime(f,bestT);
  return f;
}
const STROKE_COST={smash:{cost:30,rest:.95},smash_lunge:{cost:20,rest:.85},lunge:{cost:20,rest:.75},clear:{cost:2.0,rest:.25},drop:{cost:1.2,rest:.18},serve:{cost:.5,rest:.08},serve_short:{cost:.5,rest:.08}};
const fatigue=p=>clamp((45-(p.stamina??100))/45,0,1);
const lactate=p=>clamp(-(p.stamina??100)/50,0,1);
function recover(p,dt,moving=false){
  const wait=Math.min(p.rest||0,dt);p.rest=Math.max(0,(p.rest||0)-wait);
  if(!moving)p.stamina=Math.min(100,(p.stamina??100)+4.5*(dt-wait));
}
function strike(p,a,b,kind,by,pace=1,behind=false,charge=0,timingMul=1,smashDive=false){
  const isLunge=kind==='lunge',ch=kind==='smash'?clamp(charge||0,0,1):0,isServe=kind==='serve'||kind==='serve_short',absZ=Math.abs(a.z),sweet=!isServe&&absZ>=1.9&&absZ<=3.8;
  const fat=fatigue(p),od=(p.stamina??100)<0;
  let power=(kind==='smash'?(1+.40*ch)*(1-.10*fat):isLunge?.82:1)*timingMul;
  if(behind&&kind==='smash')power*=.74;
  if(behind&&kind==='clear')power*=.88;
  const effPace=(pace/Math.max(.68,power))*(isLunge?1.12:behind?1.08:1)*(sweet?.84:1);
  if(!isServe&&od)power*=.3;
  const f=solveFlight(a,b,kind,by,effPace,sweet,!isServe&&od);
  f.power=power;f.charge=ch;f.sweet=sweet;
  const sc=STROKE_COST[isLunge&&smashDive?'smash_lunge':kind]||STROKE_COST.clear;
  p.stamina=Math.max(-50,(p.stamina??100)-sc.cost);p.rest=Math.max(p.rest||0,sc.rest);
  p.smashCharge=kind==='smash'?ch:0;
  if(isLunge){p.lunge=smashDive?1.25:1;p.lungeSlow=smashDive?.72:.52;}
  return f;
}
function autoStroke(p,height,reach,rally){
  if(reach>.90)return 'lunge';
  if((p.stamina??100)>=25&&height>2.05&&reach<.82&&rally>1)return 'smash';
  return rally%6===3?'drop':'clear';
}
function move(p,a,x,z,speed,dt){
  p.brake=Math.max(0,(p.brake||0)-dt);
  p.lungeSlow=Math.max(0,(p.lungeSlow||0)-dt);
  p.lunge=Math.max(0,(p.lunge||0)-dt*2.1);
  p.whiffCd=Math.max(0,(p.whiffCd||0)-dt);
  if((p.airborne||0)>0){
    p.airborne=Math.max(0,p.airborne-dt);
    const ad=Math.exp(-dt*.95);p.vx=(p.vx||0)*ad;p.vz=(p.vz||0)*ad;
    a.x=clamp(a.x+p.vx*dt,-3.55,3.55);a.z=p.s*clamp(a.z*p.s+p.vz*p.s*dt,.70,8.10);
    p.speed=Math.hypot(p.vx,p.vz);
    if(p.airborne===0){p.brake=Math.max(p.brake,.12);p.vx*=.65;p.vz*=.65;}
    return;
  }
  const fat=fatigue(p),lac=lactate(p),curSpd=Math.hypot(p.vx||0,p.vz||0),d=Math.hypot(x,z);
  if(speed>0&&curSpd>3.2&&d>.01){
    const dot=(p.vx*x+p.vz*z)/(curSpd*d);
    if(dot<-.45){p.brake=Math.max(p.brake,.14);p.vx*=.90;p.vz*=.90;}
  }
  let eff=speed*.80*(1-.24*fat-.17*lac);if(p.brake>0)eff*=.76;if(p.lungeSlow>0)eff*=.52;
  const accel=Math.max(12,(p.brake>0?20:28)-9*fat-6*lac);
  const k=d===0?0:Math.min(eff/d,1/dt),l=1-Math.exp(-dt*accel);
  p.vx=mix(p.vx||0,x*k,l);p.vz=mix(p.vz||0,z*k,l);
  const ox=a.x,oz=a.z;
  a.x=clamp(a.x+p.vx*dt,-3.55,3.55);a.z=p.s*clamp(a.z*p.s+p.vz*p.s*dt,.70,8.10);
  if(speed>0)recover(p,dt,Math.hypot(a.x-ox,a.z-oz)>.2*dt);
  p.speed=Math.hypot(p.vx,p.vz);p.step+=dt*p.speed*3.88;
}
function finishPoint(p){p.stamina=100;p.rest=0;p.brake=0;p.lungeSlow=0;p.lunge=0;p.airborne=0;p.charge=0;p.smashCharge=0;p.whiffCd=0;p.sw=null;}

const idleInput=()=>({x:0,z:0,stroke:'',assist:false,queued:'',buffer:0,manual:0,charge:0});
const STROKES=['auto','smash','drop','clear'];

class HostMatch{
  constructor(first=0,options){
    this.series=createSeries(options);this.score=[0,0];this.first=this.server=first;
    this.best=this.shot=0;this.paused=false;this.resume=[false,false];this.delay=0;
    this.resetPoint();
  }
  hydrate(s){
    if(!s)return;
    if(s.series)this.series={target:s.series.target,bestOf:s.series.bestOf,wins:[...s.series.wins],results:s.series.results.map(x=>[...x])};
    if(s.score)this.score=[...s.score];
    if(typeof s.server==='number')this.server=s.server;
    if(typeof s.best==='number')this.best=s.best;
    if(typeof s.shot==='number')this.shot=s.shot;
    if(typeof s.rally==='number')this.rally=s.rally;
    this.paused=Boolean(s.paused);this.phase=s.phase||'ready';
    this.ready=s.ready?[...s.ready]:[false,false];this.resume=s.resume?[...s.resume]:[false,false];
    this.inputs=[idleInput(),idleInput()];
    if(s.players&&s.players.length===2){
      this.players=s.players.map(p=>({s:p.s,stamina:p.stamina??100,rest:0,x:p.x,z:p.z,vx:p.vx||0,vz:p.vz||0,speed:p.speed||0,step:p.step||0,swing:p.swing||0,smash:Boolean(p.smash),side:p.side||1,brake:0,lunge:p.lunge||0,lungeSlow:0,airborne:0,charge:p.charge||0,smashCharge:p.smashCharge||0,whiffCd:0,sw:null,contact:p.contact?{...p.contact}:null}));
    }
    if(s.ball)this.ball={...s.ball};
    this.flight=s.flight?{...s.flight,origin:{...s.flight.origin},dest:{...s.flight.dest},contact:{...s.flight.contact}}:null;
    this.votes=[!!s.votes?.[0],!!s.votes?.[1]]; if(this.phase==='between')this.delay=s.delay??1.2;
  }
  resetPoint(){
    this.phase='ready';this.ready=[false,false];this.inputs=[idleInput(),idleInput()];this.rally=0;this.flight=null;
    const dir=this.score[this.server]%2?-1:1;
    this.players=[1,-1].map((s,idx)=>({s,stamina:this.players?.[idx]?.stamina??100,rest:0,x:s*dir*1.06,z:s*4.27,vx:0,vz:0,speed:0,step:0,swing:0,smash:false,side:1,brake:0,lunge:0,lungeSlow:0,airborne:0,charge:0,smashCharge:0,whiffCd:0,sw:null,contact:null}));
    const p=this.players[this.server];
    this.ball={x:p.x-p.s*.62,y:1.175,z:p.z-p.s*.5};
  }
  suspend(){if(this.phase==='end')return;this.paused=true;this.resume=[false,false];this.inputs=[idleInput(),idleInput()];}
  command(i,m){
    if (this.phase==='between' && this.score.includes(this.series.target) && !this.paused) {
      if(m.type==='skip' && m.game===this.series.results.length){
        this.votes[i]=true;
        if(this.votes.every(Boolean))this.delay=0;
        return true;
      }
      return false;
    }
    if(this.paused){if(m.type==='resume'){this.resume[i]=true;if(this.resume.every(Boolean))this.paused=false;}return true;}
    if(m.type==='pause'&&this.phase!=='end'){this.suspend();return true;}
    if(this.phase==='end'&&m.type==='again'){this.ready[i]=true;if(this.ready.every(Boolean))Object.assign(this,new HostMatch(1-this.first,this.series));return true;}
    if(m.type==='ready'&&this.phase==='ready'){this.ready[i]=true;if(i===this.server)this.serveKind=m.serve==='short'?'serve_short':'serve';if(this.ready.every(Boolean))this.hit(this.server,this.serveKind||'serve');return true;}
    if(m.type!=='input'||!['ready','play'].includes(this.phase))return false;
    const a=this.inputs[i],nx=[-1,1].includes(m.x)?m.x:0,nz=[-1,1].includes(m.z)?m.z:0,na=m.assist===true,ns=STROKES.includes(m.stroke)?m.stroke:'',nc=m.charging===true&&!m.tap;
    const ch=nx!==a.x||nz!==a.z||na!==a.assist||ns!==a.stroke||nc!==Boolean(a.charging)||Boolean(m.tap);
    a.x=nx;a.z=nz;a.assist=na;a.stroke=ns;a.charging=nc;
    const pl=this.players[i];
    if(!nc)pl.charge=0;
    else if(typeof m.charge==='number'&&m.charge>(pl.charge||0))pl.charge=clamp(m.charge,0,1);
    if(m.tap&&a.stroke&&this.phase==='play'){
      const p=this.players[i];
      if((p.whiffCd||0)<=0&&(!p.sw||p.sw.hit)){
        const isSmash=a.stroke==='smash',ch=isSmash?clamp(Number(m.charge)||0,0,1):0;
        p.smash=isSmash;p.smashCharge=ch;p.swing=1;
        if(isSmash&&ch>=1){p.airborne=.58;p.sw={kind:'smash',charge:1,elapsed:0,lead:.10,dur:.42,hit:false};}
        else p.sw={kind:a.stroke,charge:0,elapsed:0,lead:.015,dur:.20,hit:false};
      }
    }
    return ch;
  }
  hit(i,kind,behind=false,timingMul=1,smashDive=false){
    const p=this.players[i],q=this.players[1-i],a=this.inputs[i],s=p.s;
    const serve=kind==='serve'||kind==='serve_short',shortServe=kind==='serve_short',hard=kind==='smash',lunge=kind==='lunge',wide=this.rally>=5&&Math.random()<.63;
    let x=serve?-Math.sign(p.x)*rand(shortServe?.65:.95,shortServe?1.55:1.95):a.x?s*a.x*2.82:wide?-Math.sign(q.x||s)*rand(2.35,2.92):clamp(-q.x*1.23+rand(-1.05,1.05),-2.85,2.85);
    if(lunge)x=clamp(x*.65+rand(-.5,.5),-2.45,2.45);
    const d=shortServe?rand(2.05,2.75):serve?rand(5.1,6.8):lunge?rand(2.6,4.1):kind==='drop'?rand(1.15,2.15):hard?rand(3.9,6.2):behind?rand(3.1,4.5):rand(6.35,7.68);
    const z=-s*clamp(d+(serve||lunge||behind?0:a.z*.42),.95,7.75);
    this.flight=strike(p,this.ball,{x,y:.05,z},kind,i,1.0,behind,a.charge||0,timingMul,smashDive);
    if(smashDive){p.x=clamp(mix(p.x,this.ball.x,.62),-3.55,3.55);p.z=s*clamp(mix(p.z*s,this.ball.z*s,.52),.70,8.10);}
    this.phase='play';p.smash=hard;p.swing=1;p.side=Math.sign((this.ball.x-p.x)*s||1);
    p.contact={x:this.ball.x,y:this.ball.y,z:this.ball.z};
    a.queued='';a.buffer=0;a.charge=0;a.manual=.075;
    this.shot++;if(!serve)this.rally++;this.best=Math.max(this.best,this.rally);
  }
  step(dt){
    if(this.paused||this.phase==='ready'||this.phase==='end')return;
    for(const p of this.players)p.swing=Math.max(0,p.swing-dt*(p.smash?(1.85-.65*(p.smashCharge||0)):2.84));
    if(this.phase==='between'){
      this.delay-=dt;
      for(const p of this.players)move(p,p,0,0,0,dt);
      if(this.delay<=0){
        if(completeSeries(this.series)){this.phase='end';this.ready=[false,false];}
        else{if(this.score[this.server]===this.series.target)this.score=[0,0];this.resetPoint();}
      }
      return;
    }
    const f=this.flight;
    f.age=Math.min(f.age+dt,f.duration);
    this.ball=sample(f,f.age/f.duration);
    if(f.age>=f.duration){
      this.players.forEach(finishPoint);
      this.server=f.by;this.score[f.by]++;this.phase='between';
      recordSeries(this.series,this.score);
      this.votes=[false,false]; this.delay=this.score.includes(this.series.target)?14:1.55;
      return;
    }
    for(let i=0;i<2;i++){
      const p=this.players[i],a=this.inputs[i],s=p.s;
      let x=a.x*s,z=a.z*s;
      if(x||z)a.manual=.085;a.manual-=dt;a.buffer-=dt;
      if(a.buffer<=0)a.queued='';
      const assist=(a.assist||a.queued==='auto')&&a.manual<=0;
      if(assist){x=f.by===i?-p.x:f.contact.x-p.x-s*.48;z=f.by===i?s*4.15-p.z:f.contact.z-p.z+s*.41;}
      move(p,p,x,z,assist?(f.kind==='smash'?4.2:5.1):7.15,dt);
      if(a.charging)p.charge=Math.min(1,(p.charge||0)+dt/.36);
      else p.charge=0;
    }
    for(let k=0;k<2;k++){
      const pl=this.players[k];
      if(pl.sw){pl.sw.elapsed+=dt;if(pl.sw.elapsed>=pl.sw.dur){if(!pl.sw.hit)pl.whiffCd=.16;pl.sw=null;}}
    }
    const i=1-f.by,p=this.players[i],b=this.ball,sw=p.sw;
    if(!sw||sw.hit||sw.elapsed<sw.lead||sw.elapsed>sw.dur)return;
    const isSmashSw=sw.kind==='smash',vsSmash=f.kind==='smash',canDive=vsSmash&&(p.stamina??100)>20&&!isSmashSw,lac=lactate(p);
    const maxR=(canDive?3.85:vsSmash&&!isSmashSw?1.75:isSmashSw?1.34:sw.kind==='auto'?1.36:1.48)*(1-.12*lac),yMax=isSmashSw?3.35:2.85,yMin=isSmashSw?1.32:.20;
    if(b.z*p.s<.25||b.y>yMax||b.y<yMin)return;
    const reach=Math.hypot(b.x-p.x,b.z-p.z+p.s*.29);
    if(reach>maxR)return;
    sw.hit=true;
    const mid=(sw.lead+sw.dur)*.5,half=(sw.dur-sw.lead)*.5;
    const timingMul=Math.abs(sw.elapsed-mid)/Math.max(.01,half)<=.52?1.04:.88;
    const behind=(b.z-p.z)*p.s>.26,lungeT=1.28*(1-.10*lac),smashDive=canDive&&reach>lungeT;
    let kind=reach>lungeT&&!isSmashSw?'lunge':(sw.kind==='auto'?autoStroke(p,b.y,reach,this.rally):sw.kind);
    if(kind==='smash'&&b.y<1.42)kind='clear';
    this.inputs[i].charge=sw.charge;
    this.hit(i,kind,behind,timingMul,smashDive);
  }
  snapshot(){
    const f=this.flight;
    return {
      type:'state',
      series:{target:this.series.target,bestOf:this.series.bestOf,wins:[...this.series.wins],results:this.series.results.map(x=>[...x])},
      phase:this.phase, delay:this.delay, votes:this.votes,
      players:this.players.map(p=>({
        s:p.s,stamina:r2(p.stamina??100),x:r2(p.x),z:r2(p.z),vx:r2(p.vx),vz:r2(p.vz),speed:r2(p.speed),step:r2(p.step),
        swing:r2(p.swing),smash:p.smash,side:p.side,lunge:r2(p.lunge||0),charge:r2(p.charge||0),smashCharge:r2(p.smashCharge||0),
        jumpT:p.airborne>0?1-p.airborne/.58:0, contact:p.contact?{x:r2(p.contact.x),y:r2(p.contact.y),z:r2(p.contact.z)}:null
      })),
      score:[...this.score],server:this.server,
      ball:{x:r2(this.ball.x),y:r2(this.ball.y),z:r2(this.ball.z)},
      flight:f?{
        origin:{x:r3(f.origin.x),y:r3(f.origin.y),z:r3(f.origin.z)},
        dest:{x:r3(f.dest.x),y:r3(f.dest.y),z:r3(f.dest.z)},
        contact:{x:r3(f.contact.x),y:r3(f.contact.y),z:r3(f.contact.z)},
        k:f.k,g:r2(f.g),vx0:r3(f.vx0),vy0:r3(f.vy0),vz0:r3(f.vz0),
        age:r3(f.age),power:r2(f.power??1),sweet:f.sweet,by:f.by,kind:f.kind,duration:r3(f.duration),hit:r3(f.hit)
      }:null,
      rally:this.rally,best:this.best,shot:this.shot,paused:this.paused,
      ready:[...this.ready],resume:[...this.resume]
    };
  }
}

if(typeof module!=='undefined'&&module.exports){module.exports={HostMatch};return;}

const ICE_SERVERS=[
  {urls:['stun:stun.miwifi.com:3478','stun:stun.qq.com:3478']},
  {urls:['stun:stun.chat.bilibili.com:3478','stun:stun.cloudflare.com:3478']},
  {urls:['stun:stun.l.google.com:19302']}
];
const GAME_CMDS=new Set(['input','ready','pause','resume','again','skip']);
const REGION_LABELS={apac:'\u4E9A\u592A',wnam:'\u7F8E\u897F',oc:'\u5927\u6D0B\u6D32',weur:'\u6B27\u6D32',enam:'\u7F8E\u4E1C',eeur:'\u4E1C\u6B27',sam:'\u5357\u7F8E'};
const PROBE_CACHE_KEY='SkyRally.bestRegion.v1';

let seat=-1,code='',roomOpts={target:7,bestOf:1},wsSend=null,onState=null,onPingCb=null,linkMode='auto';
let pc=null,ctrl=null,fast=null,active=false,probingP2P=false,host=null,loopId=null,pingId=null,watchId=null,discTimer=null;
let lastTime=0,seqOut=0,seqIn=0,lastServerSnap=null,iceQueue=[];
let p2pRtt=0,p2pJitter=0,wsRtt=180,activeRegion='apac',lastPeerRx=0,badP2PStrikes=0,probeSamples=[],probeTimer=null;
let bestRegionInfo=null,probePromise=null;

function regionLabel(r){return REGION_LABELS[r]||r||'\u8282\u70B9';}
function setBadge(label){
  const el=document.getElementById('online');
  if(el&&code)el.textContent='\u623F\u95F4 '+code+' \xB7 '+label;
}
function chSend(ch,obj){try{if(ch&&ch.readyState==='open')ch.send(JSON.stringify(obj));}catch{}}
// A single low-rate feed serves all viewers and the authoritative replay recorder.
let lastFeed=0;
function broadcastFeed(snap,critical){
  const now=performance.now();
  if(critical||now-lastFeed>=48){lastFeed=now;wsSend?.('feed',{snapshot:snap});}
}
function pushHostState(reliable){
  if(!host||!active)return;
  const snap=host.snapshot();
  snap.seq=++seqOut;broadcastFeed(snap,reliable);
  onState&&onState(snap);
  // ALWAYS send critical serve/hit frames over fast UDP first (0ms HOL blocking!), with ctrl backup
  const raw=JSON.stringify(snap);
  try{if(fast&&fast.readyState==='open')fast.send(raw);}catch{}
  if(reliable){try{if(ctrl&&ctrl.readyState==='open')ctrl.send(raw);}catch{}}
}
function sendCheckpoint(){
  if(seat===0&&host&&active&&wsSend)wsSend('p2p_checkpoint',{snapshot:host.snapshot()});
}
let lastRafStep=0,lastNetPush=0;
function stepHostDt(dt){
  if(!active||!host||seat!==0)return;
  if(host.paused||host.phase==='ready'||host.phase==='end')return;
  const pp=host.phase,ps=host.shot,pt=host.score[0]+host.score[1];
  let left=Math.min(.08,dt);
  while(left>0){const s=Math.min(1/120,left);host.step(s);left-=s;}
  const critical=host.phase!==pp||host.shot!==ps||(host.score[0]+host.score[1])!==pt;
  const now=performance.now();
  // Host local UI updates every frame smoothly; network pushes at ~60Hz (15ms) or immediately on critical event
  const snap=host.snapshot();
  onState&&onState(snap);
  broadcastFeed(snap,critical);
  if(critical||now-lastNetPush>=15){
    lastNetPush=now;
    snap.seq=++seqOut;
    const raw=JSON.stringify(snap);
    try{if(fast&&fast.readyState==='open')fast.send(raw);}catch{}
    if(critical){try{if(ctrl&&ctrl.readyState==='open')ctrl.send(raw);}catch{}}
  }
  if(host.phase!==pp&&(host.phase==='between'||host.phase==='end'))sendCheckpoint();
}
function startHostLoop(){
  if(loopId!==null)return;
  lastTime=performance.now();
  // Backup interval ONLY steps if requestAnimationFrame is paused (e.g., background tab)
  loopId=setInterval(()=>{
    if(!active||!host)return;
    const now=performance.now();
    if(now-lastRafStep<45)return;
    const dt=Math.min(.08,(now-lastTime)/1000);
    lastTime=now;
    stepHostDt(dt);
  },25);
}
function startP2PPing(){
  if(pingId!==null)clearInterval(pingId);
  const fire=()=>chSend(fast,{type:seat===0?'hping':'ping',t:performance.now()});
  fire();pingId=setInterval(fire,1000);
  if(watchId!==null)clearInterval(watchId);
  watchId=setInterval(()=>{
    if(!active)return;
    const silent=performance.now()-lastPeerRx;
    if(silent>2200){fallback('\u76F4\u8FDE\u8D85\u65F6\u5207\u56DE\u8282\u70B9');return;}
    if(p2pRtt>0&&wsRtt>0&&p2pRtt>wsRtt+45){
      if(++badP2PStrikes>=3){fallback('\u8282\u70B9\u66F4\u7A33\u5B9A');return;}
    }else badP2PStrikes=0;
  },500);
}
function promoteToP2P(){
  if(active)return;
  probingP2P=false;
  if(probeTimer){clearInterval(probeTimer);probeTimer=null;}
  active=true;seqOut=0;seqIn=0;badP2PStrikes=0;lastPeerRx=performance.now();
  if(seat===0){
    window.__srRtt=0;
    host=new HostMatch(0,roomOpts);
    host.hydrate(lastServerSnap);
    wsSend&&wsSend('p2p',{active:true});
    chSend(ctrl,{type:'p2p_promote'});
    pushHostState(true);startHostLoop();startP2PPing();
    setBadge('P2P '+Math.round(p2pRtt||1)+'ms');
  }
}
function startPreFlightProbe(){
  if(probingP2P||active||seat!==0)return;
  probingP2P=true;probeSamples=[];
  let tries=0;
  const sendProbe=()=>{
    if(!probingP2P||active||!fast||fast.readyState!=='open'){clearInterval(probeTimer);probeTimer=null;return;}
    if(++tries>6){
      probingP2P=false;clearInterval(probeTimer);probeTimer=null;
      // P2P probe did not converge fast enough; stay cleanly on optimal server relay
      return;
    }
    chSend(fast,{type:'probe_ping',t:performance.now()});
  };
  sendProbe();
  probeTimer=setInterval(sendProbe,120);
}
function handlePeerMsg(raw,isCtrl){
  let m;try{m=JSON.parse(raw);}catch{return;}
  if(!m||typeof m!=='object')return;
  lastPeerRx=performance.now();
  if(m.type==='probe_ping'){chSend(fast,{type:'probe_pong',t:m.t});return;}
  if(m.type==='probe_pong'&&seat===0&&probingP2P&&typeof m.t==='number'){
    const ms=Math.max(1,performance.now()-m.t);
    probeSamples.push(ms);
    if(probeSamples.length>=3){
      const sorted=[...probeSamples].sort((a,b)=>a-b);
      const med=sorted[1],jitter=sorted[sorted.length-1]-sorted[0];
      p2pRtt=med;p2pJitter=jitter;
      // Quality gate: only promote to P2P if low jitter and genuinely faster than (or comparable to) optimal server
      const serverBench=wsRtt>0?wsRtt:180;
      if(jitter<48&&med<Math.max(115,serverBench-8)){
        promoteToP2P();
      }else{
        probingP2P=false;if(probeTimer){clearInterval(probeTimer);probeTimer=null;}
      }
    }
    return;
  }
  if(m.type==='p2p_promote'&&seat===1){
    if(!active){
      active=true;seqOut=0;seqIn=0;badP2PStrikes=0;lastPeerRx=performance.now();
      startP2PPing();
      setBadge('P2P');
    }
    return;
  }
  if(m.type==='p2p_fallback'){
    fallback();
    return;
  }
  if(m.type==='ping'){chSend(fast,{type:'pong',t:m.t});return;}
  if(m.type==='hping'){chSend(fast,{type:'hpong',t:m.t});return;}
  if(m.type==='pong'||m.type==='hpong'){
    if(typeof m.t==='number'){
      const ms=Math.max(1,performance.now()-m.t);
      p2pJitter=p2pJitter?p2pJitter*.7+Math.abs(ms-p2pRtt)*.3:0;
      p2pRtt=p2pRtt?p2pRtt*.7+ms*.3:ms;
      window.__srRtt=seat===0?0:p2pRtt;
      onPingCb&&onPingCb(Math.round(p2pRtt));
      setBadge((linkMode==='lan'?'LAN ':'P2P ')+Math.round(p2pRtt)+'ms');
    }
    return;
  }
  if(seat===0){
    if(!host||!active||!GAME_CMDS.has(m.type))return;
    if(typeof m.seq==='number'){if(m.seq<=seqIn)return;seqIn=m.seq;}
    const pp=host.phase,ps=host.shot;
    const changed=host.command(1,m);
    if(m.type!=='input'||changed||host.shot!==ps||host.phase!==pp){
      if(m.tap&&host.phase==='play'&&!host.paused)host.step(1/120);
      pushHostState(m.type!=='input'||host.shot!==ps||host.phase!==pp);
    }
  }else if(m.type==='state'){
    if(typeof m.seq==='number'){if(m.seq<=seqIn)return;seqIn=m.seq;}
    if(!active){active=true;lastPeerRx=performance.now();startP2PPing();setBadge(linkMode==='lan'?'LAN':'P2P');}
    onState&&onState(m);
  }
}
function checkReady(){
  if(!ctrl||!fast||ctrl.readyState!=='open'||fast.readyState!=='open'||active)return;
  lastPeerRx=performance.now();
  if(seat===0){
    if(linkMode==='lan')promoteToP2P();
    else startPreFlightProbe();
  }
}
function bindChannel(ch,isCtrl){
  if(isCtrl)ctrl=ch;else fast=ch;
  ch.onopen=checkReady;ch.onmessage=e=>handlePeerMsg(e.data,isCtrl);ch.onclose=()=>{if(active)fallback();};
}
function fallback(){
  const was=active;
  const finalSnap=seat===0&&host?host.snapshot():null;
  if(was&&ctrl&&ctrl.readyState==='open')chSend(ctrl,{type:'p2p_fallback'});
  stop();
  if(was){
    wsSend&&wsSend('p2p',{active:false,snapshot:finalSnap});
    setBadge(regionLabel(activeRegion)+(wsRtt?' '+Math.round(wsRtt)+'ms':''));
  }
}
function stop(){
  active=false;probingP2P=false;host=null;iceQueue=[];p2pRtt=0;p2pJitter=0;badP2PStrikes=0;probeSamples=[];
  if(loopId!==null){clearInterval(loopId);loopId=null;}
  if(pingId!==null){clearInterval(pingId);pingId=null;}
  if(watchId!==null){clearInterval(watchId);watchId=null;}
  if(probeTimer!==null){clearInterval(probeTimer);probeTimer=null;}
  if(discTimer!==null){clearTimeout(discTimer);discTimer=null;}
  try{ctrl&&ctrl.close();}catch{}
  try{fast&&fast.close();}catch{}
  try{pc&&pc.close();}catch{}
  ctrl=null;fast=null;pc=null;
}
function createPC(){
  stop();
  if(typeof RTCPeerConnection==='undefined')return null;
  // Pure LAN mode uses iceServers: [] so WebRTC ONLY gathers local LAN host candidates (1-3ms direct Wi-Fi!)
  const cfg=linkMode==='lan'?{iceServers:[],iceCandidatePoolSize:0}:{iceServers:ICE_SERVERS,iceCandidatePoolSize:2};
  const conn=new RTCPeerConnection(cfg);
  pc=conn;
  conn.onicecandidate=e=>{if(e.candidate&&wsSend)wsSend('rtc',{kind:'ice',data:e.candidate});};
  conn.oniceconnectionstatechange=()=>{
    if(pc!==conn)return;
    const st=conn.iceConnectionState;
    if(st==='failed'||st==='closed'){fallback();return;}
    if(st==='disconnected'){
      if(discTimer)clearTimeout(discTimer);
      discTimer=setTimeout(()=>{if(pc===conn&&conn.iceConnectionState==='disconnected')fallback();},1500);
    }else if(st==='connected'||st==='completed'){
      if(discTimer){clearTimeout(discTimer);discTimer=null;}
    }
  };
  conn.ondatachannel=e=>{if(e.channel.label==='ctrl')bindChannel(e.channel,true);else if(e.channel.label==='fast')bindChannel(e.channel,false);};
  return conn;
}
async function flushIce(){if(!pc||!pc.remoteDescription)return;while(iceQueue.length){try{await pc.addIceCandidate(iceQueue.shift());}catch{}}}

// Multi-region automatic server addressing prober (measures real DO round-trip across APAC / WNAM / OC / WEUR)
async function probeBestRegion(force=false){
  if(location.protocol==='file:')return {region:'local',label:'\u5C40\u57DF\u7F51',rtt:1,colo:'LAN'};
  if(!force&&bestRegionInfo&&Date.now()-bestRegionInfo.ts<300000)return bestRegionInfo;
  if(!force){
    try{
      const cached=JSON.parse(sessionStorage.getItem(PROBE_CACHE_KEY));
      if(cached&&Date.now()-cached.ts<300000){bestRegionInfo=cached;activeRegion=cached.region;return cached;}
    }catch{}
  }
  if(probePromise&&!force)return probePromise;
  probePromise=(async()=>{
    try{await fetch('/health',{cache:'no-store'});}catch{}
    const regions=['apac','wnam','oc','weur'];
    const measure=async(r)=>{
      let best=9999,colo='';
      for(let i=0;i<2;i++){
        const t0=performance.now();
        try{
          const res=await fetch('/probe?r='+r+'&_='+Date.now()+i,{cache:'no-store'});
          if(res.ok){
            const dt=performance.now()-t0;
            const d=await res.json();
            if(dt<best){best=dt;colo=d.colo||'';}
          }
        }catch{}
      }
      return {region:r,label:regionLabel(r),rtt:Math.round(best),colo};
    };
    const results=await Promise.all(regions.map(measure));
    results.sort((a,b)=>a.rtt-b.rtt);
    const win=results[0]||{region:'apac',label:regionLabel('apac'),rtt:0,colo:''};
    bestRegionInfo={...win,all:results,ts:Date.now()};
    activeRegion=win.region;
    try{sessionStorage.setItem(PROBE_CACHE_KEY,JSON.stringify(bestRegionInfo));}catch{}
    probePromise=null;
    return bestRegionInfo;
  })();
  return probePromise;
}

window.__srP2P={
  get active(){return active;},
  get isHost(){return active&&seat===0;},
  get bestRegion(){return bestRegionInfo;},
  tickHost(dt){
    if(!active||seat!==0||!host)return;
    lastRafStep=lastTime=performance.now();
    stepHostDt(dt);
  },
  setMode(m){linkMode=m==='lan'?'lan':'auto';},
  regionLabel,
  probeBestRegion,
  setWsRtt(ms,region){
    wsRtt=ms;
    if(region)activeRegion=region;
    if(!active&&code)setBadge(regionLabel(activeRegion)+' '+Math.round(ms)+'ms');
  },
  onJoined(s,c,opts,sendFn,stateFn,pingFn,region){
    seat=s;code=c;roomOpts=opts||{target:7,bestOf:1};wsSend=sendFn;onState=stateFn;onPingCb=pingFn||null;lastServerSnap=null;
    if(region)activeRegion=region;
  },
  onServerState(s){lastServerSnap=s;},
  async onPaired(){
    // On a local LAN host server (127.0.0.1 / 192.168.x.x / 10.x.x.x), native TCP_NODELAY WebSocket is already 0.5-2ms — NEVER switch to WebRTC!
    if(location.protocol==='file:'||/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname))return;
    if(seat!==0)return;
    const conn=createPC();if(!conn)return;
    bindChannel(conn.createDataChannel('ctrl',{ordered:true}),true);
    bindChannel(conn.createDataChannel('fast',{ordered:false,maxRetransmits:0}),false);
    try{const offer=await conn.createOffer();await conn.setLocalDescription(offer);wsSend&&wsSend('rtc',{kind:'offer',data:conn.localDescription});}catch{stop();}
  },
  async onSignal(kind,data){
    try{
      if(kind==='offer'&&seat===1){
        const conn=createPC();if(!conn)return;
        await conn.setRemoteDescription(new RTCSessionDescription(data));await flushIce();
        const ans=await conn.createAnswer();await conn.setLocalDescription(ans);
        wsSend&&wsSend('rtc',{kind:'answer',data:conn.localDescription});
      }else if(kind==='answer'&&seat===0&&pc){
        await pc.setRemoteDescription(new RTCSessionDescription(data));await flushIce();
      }else if(kind==='ice'&&data){
        const cand=new RTCIceCandidate(data);
        if(pc&&pc.remoteDescription)await pc.addIceCandidate(cand);else iceQueue.push(cand);
      }
    }catch{}
  },
  send(type,payload){
    if(!active||!GAME_CMDS.has(type))return false;
    const msg={type,...payload};
    if(seat===0){
      if(!host)return false;
      const pp=host.phase,ps=host.shot,changed=host.command(0,msg);
      if(type!=='input'||changed||host.shot!==ps||host.phase!==pp){
        if(msg.tap&&host.phase==='play'&&!host.paused)host.step(1/120);
        pushHostState(type!=='input'||host.shot!==ps||host.phase!==pp);
      }
      return true;
    }
    if(type==='input'){msg.seq=++seqOut;chSend(fast,msg);if(msg.tap)chSend(ctrl,msg);}
    else chSend(ctrl,msg);
    return true;
  },
  stop,
  reset(){stop();seat=-1;code='';lastServerSnap=null;wsSend=null;onState=null;onPingCb=null;}
};
})();
