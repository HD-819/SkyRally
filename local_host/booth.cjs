const {Recorder}=require('./highlights.cjs');
function send(ws,data){try{if(ws?.readyState===1)ws.send(data);}catch{}}
function booth(r){
  return r.booth??=new Booth(r);
}
class Booth {
  constructor(room){this.room=room;this.watchers=new Set();this.reset();}
  reset(){this.film=new Recorder();this.latest=null;this.peak=0;}
  each(raw){for(const ws of this.watchers)send(ws,raw);}
  all(raw){this.each(raw);for(const s of this.room.seats)send(s?.ws,raw);}
  count(){this.all(JSON.stringify({type:'audience',count:this.watchers.size}));}
  history(ws){for(const clip of this.film.archive)if(clip)send(ws,JSON.stringify({type:'highlight',clip}));}
  join(ws,fail){
    if(this.watchers.size>=8)return fail('观战席已满（8 人）');
    const r=this.room, {target,bestOf}=r.game.series;
    this.watchers.add(ws);
    const names=r.seats.map(s=>s?.name||'');
    send(ws,JSON.stringify({type:'joined',watch:true,seat:0,target,bestOf,code:r.code,names}));
    const paired=r.seats.every(s=>s?.ws);
    send(ws,JSON.stringify({type:'status',phase:paired?'paired':'waiting',names}));
    this.count();
    if(paired)send(ws,JSON.stringify(this.latest||{type:'state',...r.game.snapshot()}));
    this.history(ws);
  }
  drop(ws){if(this.watchers.delete(ws))this.count();}
  close(){this.each(JSON.stringify({type:'error',reason:'比赛房间已关闭'}));this.watchers.clear();}
  publish(s){
    this.latest=s;
    const clip=this.film.record(s);
    if(s.phase==='ready'&&!s.shot)this.peak=0;
    this.peak=Math.max(this.peak,this.film.current?.peak||0);
    if(this.watchers.size){
      const now=Date.now(), key=[s.phase,s.shot,s.paused,s.ready,s.votes].join(':');
      if(key!==this.key||now-this.sent>=45){
        this.key=key;this.sent=now;
        const raw=JSON.stringify({...s,type:'state',peak:this.peak});
        for(const w of this.watchers)if((w.socket?.writableLength||0)<131072)send(w,raw);
      }
    }
    if(clip)this.all(JSON.stringify({type:'highlight',clip}));
  }
}
module.exports=booth;
