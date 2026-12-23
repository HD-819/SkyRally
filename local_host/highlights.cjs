// Shared by solo, LAN and the cloud relay. Time is measured in simulated seconds,
// not arrival times, so pauses and network jitter do not stretch the film.
const speed = f => Math.round(3.6*Math.hypot(f.vx0,f.vy0,f.vz0));
const fields = ['x','z','vx','vz','speed','step','swing','side','lunge','charge','smashCharge','stamina','jumpT','prep','brake','preJump'];
function playerFrame(p) {
  return [...fields.map(k=>Math.round((p[k]||0)*1000)/1000),+!!p.smash,p.contact?[p.contact.x,p.contact.y,p.contact.z]:null];
}
function director(frames,event,line) {
  // Compare mirrored sideline, baseline and receiving-end camera positions.
  const side=event.by===0?1:-1;
  let best=-Infinity, lens;
  for(const x of [-1,1]) for(const [i,cx,cy,cz] of [[0,12,.83,2],[1,6,.84,12],[2,8,.62,-10],[3,10,.72,1]]) {
    const eye=[cx*x,cy,cz*side];
    let rating=(i===(line?2:event.kind==='lunge'?1:event.kind==='smash'?1:event.kind==='drop'?3:0))?10:0;
    for(const {b,p} of frames.filter((_,j)=>j%4===0)) {
      const dx=b[0]-eye[0], dz=b[2]-eye[2], len=dx*dx+dz*dz;
      const t=-eye[2]/dz, y=cy+t*(b[1]-cy);
      if(t>0&&t<1&&Math.abs(eye[0]+dx*t)<3.16&&y>.76&&y<1.64)rating-=.6;
      for(const a of p){
        const u=((a[0]-eye[0])*dx+(a[1]-eye[2])*dz)/len;
        if(u>0&&u<.97&&cy+u*(b[1]-cy)<2&&Math.hypot(eye[0]+dx*u-a[0],eye[2]+dz*u-a[1])<.4)rating-=2;
      }
    }
    if(rating>best){best=rating;lens=eye;}
  }
  return lens;
}
class Recorder {
  constructor(){this.current=null;this.best=null;this.archive=[];}
  record(s){
    if(s.phase==='ready'&&!s.shot){this.current=null;this.best=null;this.archive=[];}
    const f=s.flight, end=s.phase==='between';
    if(!f||s.paused||(!end&&s.phase!=='play'))return;
    if(!this.current){
      if(end)return;
      this.current={frames:[],rank:0,smashes:0,saves:0,returns:[0,0],peak:0,base:0};
    }
    const c=this.current, last=c.frames.at(-1);
    const hit=c.shot!==s.shot;
    if(hit){
      if(last){
        // Invert the previous shot's horizontal drag at the new contact.
        const old=c.flight, dz=f.origin.z-old.origin.z;
        const age=-Math.log(Math.max(.001,1-old.k*dz/old.vz0))/old.k;
        c.base=Number.isFinite(age)?Math.max(last.t+.001,c.base+Math.min(old.duration,age)):last.t+.025;
      }
      c.flight=f;
      const hard=f.kind==='smash', save=f.kind==='lunge', defend=c.kind==='smash';
      const value=(hard?(s.players[f.by].smashCharge>=.99?12:5):0)+(save?25:0)+(defend?15:0)+(f.sweet?8:0)+(s.players[f.by].stamina<0?12:0);
      if(defend)c.returns[f.by]++;
      c.rank+=value+(defend&&c.smashes>1?15:0);
      c.smashes+=+hard;c.saves+=+save;c.kind=f.kind;c.shot=s.shot;
      c.peak=Math.max(c.peak,speed(f));
      if(!c.event||value>=c.event.value){
        c.event={value,by:f.by,kind:f.kind,t:c.base};
        c.focus=c.frames.filter(a=>a.t>=c.base-1.5);
      }
    }
    const t=c.base+f.age;
    if(!hit&&!end&&last&&t-last.t<.036)return;
    const b=[s.ball.x,s.ball.y,s.ball.z];
    c.frames.push({t,b,p:s.players.map(playerFrame),hit:hit?f.kind:''});
    if(t<=c.event.t+1.5&&c.focus.length<110)c.focus.push(c.frames.at(-1));
    while(t-c.frames[0].t>7.5||c.frames.length>240)c.frames.shift();
    if(!end)return;
    this.current=null;
    // Court mesh is scaled to 118% width and 120% depth by the renderer.
    const line=Math.abs(Math.abs(b[0])-2.59*1.18)<.15||Math.abs(Math.abs(b[2])-6.7*1.2)<.15;
    const counter=c.returns[f.by]>0&&f.kind==='smash', game=s.score.includes(s.series.target);
    const rank=c.rank+s.rally*2+(game?10:0)+(counter?20:0)+(line?15:0)-(s.rally<2?10:0);
    if(!this.best||rank>=this.best.rank){
      const title=!s.rally?'发球直接得分 · ACE':counter?'绝地反击 · COMEBACK':c.saves?'极限救球 · MIRACLE SAVE':line?'精准压线 · ON THE LINE':Math.max(...c.returns)>1?'铜墙铁壁 · IRON DEFENSE':c.smashes?'雷霆一击 · THUNDER SMASH':'巅峰对决 · EPIC RALLY';
      // Keep the decisive play even when it precedes a long defensive exchange.
      const event=c.event;
      let frames=c.frames;
      if(event.t<frames[0].t&&event.value>0){
        const finish=frames.filter(a=>a.t>=t-4);
        finish[0].cut=true;
        frames=[...c.focus,...finish];
      }
      let time=0;
      frames.forEach((a,i)=>{
        const d=a.t-event.t;
        const rate=Math.min(1,.30+Math.max(0,t-a.t-.08)*4,.35+Math.max(0,Math.abs(d)-.09)*3);
        if(i)time+=a.cut ? .08 : (a.t-frames[i-1].t)/rate;
        a.at=time;
      });
      const duration=Math.min(12,Math.max(6,time+.6));
      for(const a of frames)a.at=(duration-.6)*a.at/(time||1);
      this.best={rank,title,frames,duration,lens:director(frames,event,line),seconds:+t.toFixed(1),shots:s.rally,peak:c.peak,smashes:c.smashes,saves:c.saves,score:[...s.score]};
    }
    if(game){
      const clip=this.best;this.best=null;
      clip.game=s.series.results.length;this.archive[clip.game-1]=clip;
      return clip;
    }
  }
}
module.exports={Recorder,fields,speed};
