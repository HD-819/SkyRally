const {test}=require('node:test');
const assert=require('node:assert/strict');
const {HostMatch}=require('../src/p2p_runtime.js');
const {MatchRoom}=require('../src/worker.js');
const {Recorder}=require('../local_host/highlights.cjs');

// Simulate an ordered WebSocket transport without a Cloudflare account.
class Socket extends EventTarget {
  constructor(){super();this.readyState=1;this.messages={};}
  accept(){}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
  send(raw){const m=JSON.parse(raw);this.messages[m.type]=m;}
  msg(type,data={}){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type,...data})}));}
}
test('Room relay, promotion to P2P, mid-match join, skip consensus, archives and rematch',async t=>{
  const service=new MatchRoom();
  t.mock.method(service,'ensureLoop',()=>{});
  const original=global.Response;
  global.Response=class {constructor(body,init){this.socket=init.webSocket;}};
  global.WebSocketPair=class {constructor(){const s=new Socket();return [s,s];}};
  t.after(()=>{global.Response=original;delete global.WebSocketPair;service.stopLoop();});
  async function join(watch=false){
    const {socket}=await service.fetch({url:'http://test/play?region=apac',headers:new Headers({Upgrade:'websocket'})});
    socket.msg('join',{code:'456789',watch,bestOf:3,target:7});return socket;
  }
  assert.ok((await join(true)).messages.error);
  const a=await join(),b=await join(),w=await join(true),room=service.rooms.get('456789');
  assert.equal(w.messages.status.phase,'paired');assert.equal(a.messages.audience.count,1);
  for(const type of ['input','pause','ready','again','rtc','p2p','skip'])w.msg(type,{active:true,game:1});
  assert.equal(room.game.paused,false);assert.equal(room.p2p,false);assert.deepEqual(room.game.ready,[false,false]);
  const feed=(g)=>a.msg('feed',{snapshot:g.snapshot()});
  for(let game=1;game<=2;game++){
    const p2p=game===2;
    const g=p2p?new HostMatch(0,{target:7,bestOf:3}):room.game;
    if(p2p){g.hydrate(room.game.snapshot());a.msg('p2p',{active:true});}
    const publish=()=>p2p?feed(g):service.publish(room);
    const step=()=>{for(let i=0;i<6;i++)g.step(1/120);publish();};
    for(let i=0;i<7;i++){
      g.command(0,{type:'ready'});g.command(1,{type:'ready'});publish();
      assert.equal(w.messages.state.phase,'play');
      if(i===3){const viewer=await join(true);assert.equal(viewer.messages.state.phase,'play');viewer.close();assert.equal(a.messages.audience.count,1);}
      for(let n=0;n<120&&g.phase==='play';n++)step();
      assert.equal(g.phase,'between');
      if(i<6)for(let n=0;n<40&&g.phase==='between';n++)step();
    }
    const clip=a.messages.highlight.clip;
    assert.equal(clip.game,game);assert.deepEqual(clip,b.messages.highlight.clip);assert.deepEqual(clip,w.messages.highlight.clip);
    assert.ok(clip.duration>=6&&clip.duration<=12&&clip.frames.length>5);
    const late=await join(true);assert.equal(late.messages.highlight.clip.game,game);late.close();
    g.command(0,{type:'skip',game});step();assert.equal(g.phase,'between');
    g.command(1,{type:'skip',game});step();assert.equal(g.phase,p2p?'end':'ready');
    if(p2p){g.command(0,{type:'again'});g.command(1,{type:'again'});publish();assert.equal(room.booth.film.archive.length,0);}
  }
  w.close();assert.equal(a.messages.audience.count,0);
});

test('A long diving save beats an easy final ace and retains its landing',()=>{
  const g=new HostMatch(0,{target:7,bestOf:1}),film=new Recorder();
  function capture(){return film.record(g.snapshot());}
  g.hit(0,'serve');capture();
  for(let i=0;i<16;i++){
    for(let n=0;n<16;n++){g.step(g.flight.duration/20);capture();}
    g.hit(1-g.flight.by,i===0?'smash':i===1?'lunge':'clear');capture();
  }
  g.step(g.flight.duration);capture();g.resetPoint();g.score=[6,0];g.hit(0,'serve');capture();g.step(g.flight.duration);
  const clip=capture();assert.equal(clip.saves,1);assert.equal(clip.shots,16);assert.equal(clip.smashes,1);
  assert.ok(clip.frames.some(f=>f.hit==='lunge'));assert.ok(clip.frames.some(f=>f.cut));
  assert.ok(clip.frames.at(-1).b[1]<.1);assert.ok(clip.peak>0);assert.ok(clip.lens[1]<1);
  assert.ok(clip.frames.every((f,i,all)=>!i||f.at>all[i-1].at));
});

const lanCode=require('../local_host/lan-code.cjs');
test('LAN numbers round-trip across private IPv4 ranges and exclude public destinations',()=>{
  for(const prefix of ['192.168',...Array.from({length:256},(_,i)=>`10.${i}`),...Array.from({length:16},(_,i)=>`172.${i+16}`)]){
    for(const suffix of ['0.1','17.75','255.254']){
      const ip=`${prefix}.${suffix}`,code=lanCode.encode(ip);
      assert.match(code,/^(?:\d{6}|\d{8})$/);assert.equal(lanCode.decode(code),ip);
    }
  }
  for(const code of ['000000','999999','99999999','12','localhost','192.168.0.1','10000001'])assert.equal(lanCode.decode(code),null);
});
