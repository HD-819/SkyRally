import {isTouch} from './touch.js'
const $=id=>document.getElementById(id)
const local=location.protocol==='file:'
const isLanHost=local||/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname)
const base=local?'http://127.0.0.1:8787/':location.origin+'/'
const url=base.replace(/^http/,'ws')+'play'
const key='SkyRally.seat.v1',nameKey='SkyRally.name.v1'
function loadName(){try{return (localStorage.getItem(nameKey)||'').trim().slice(0,12)}catch{return ''}}
function saveName(v){try{localStorage.setItem(nameKey,v)}catch{}}
const valid=n=>/^\d{6}$/.test(n)
function save(s){
 try{
  if(s)sessionStorage.setItem(key,JSON.stringify(s))
  else sessionStorage.removeItem(key)
 }catch{}
}
export function lobby({begin,close,paired,update,stop,unlock,options,onPing,onNames,onClip,onAudience}){
 let watching=false,attempt=0
 let socket,seat,timer,deadline=0,heartbeat,lastSeen,invite,joined=false,rttMs=null,netMode='auto'
 const box=$('lobby'),num=$('number'),nameInput=$('playerName'),lanPanel=$('lanPanel'),lanInput=$('lanHostInput')
 const modeBtns=$('netMode')?.querySelectorAll('button')||[]
 if(isLanHost&&$('netMode'))$('netMode').hidden=true
 if($('lanGoBtn'))$('lanGoBtn').onclick=()=>{
  const raw=(lanInput?.value||'').trim()
  if(!raw){$('roomError').textContent='请输入房主显示的局域网地址，例如 192.168.1.5:8787';lanInput?.focus();return}
  const dest=/^https?:\/\//i.test(raw)?raw:('http://'+raw.replace(/^\/+/,''))
  const withPort=/:(\d+)(\/|$)/.test(dest)?dest:(dest.replace(/\/+$/,'')+':8787')
  location.href=withPort.replace(/\/+$/,'')+'/#online'
 }
 for(const b of modeBtns)b.onclick=()=>{
  netMode=b.dataset.mode||'auto'
  for(const x of modeBtns)x.setAttribute('aria-pressed',x.dataset.mode===netMode)
  if(lanPanel)lanPanel.hidden=isLanHost||netMode!=='lan'
  window.__srP2P?.setMode?.(netMode)
  if($('guide'))$('guide').textContent=netMode==='lan'?'房主在本机双击「启动房主服务器.cmd」开服后，同局域网好友直接打开房主地址或点上方「直连房主」即可 1ms 零卡顿对战。':'云端自动优选：自动测速最近边缘节点，P2P 稳定自动升直连'
  b.blur()
 }
 if(nameInput)nameInput.value=loadName()
 const getPlayerName=()=>(nameInput?.value||'').replace(/[\r\n\t<>]/g,'').trim().slice(0,12)
 const net={
  get watching(){return watching},
  get active(){return joined},
  get showing(){return !box.hidden},
  open,leave,
  send(type,data={}){
   if(watching&&!['join','ping','leave'].includes(type))return
   if(window.__srP2P?.send(type,data))return
   if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type,...data}))
  }
 }
 function fitKeyboard(){
  const vp=window.visualViewport
  if(!vp||!isTouch())return
  box.style.setProperty('--visible',vp.height+'px')
  box.style.setProperty('--offset',vp.offsetTop+'px')
  if(document.activeElement===num&&!box.hidden)num.scrollIntoView({block:'nearest'})
 }
 window.visualViewport?.addEventListener('resize',fitKeyboard)
 window.visualViewport?.addEventListener('scroll',fitKeyboard)
 fitKeyboard()
 function dispose(){
  attempt++
  clearTimeout(timer);clearInterval(heartbeat)
  if(socket){
   const old=socket;socket=null
   old.close()
  }
 }
 function leave(){
  window.__srP2P?.reset()
  net.send('leave')
  dispose()
  watching=false;save(null);seat=null;deadline=0;rttMs=null;onPing?.(null)
  box.hidden=true
  const wasJoined=joined;joined=false
  close(wasJoined)
 }
 function open(error=''){
  if(box.hidden)stop()
  box.hidden=false
  $('roomTitle').textContent='联机与观战'
  $('roomHint').textContent='输入 6 位房间号加入比赛或观战。首位玩家决定赛制，另有 8 个观战席。'
  $('entry').hidden=false;$('waiting').hidden=true
  $('join').textContent='加入比赛';$('watch').disabled=$('join').disabled=false
  $('roomError').textContent=error
  window.__srP2P?.setMode?.(netMode)
  if(lanPanel)lanPanel.hidden=isLanHost||netMode!=='lan'
  if(isLanHost){
   $('guide').textContent='局域网模式 · 玩家和观众请连接同一台房主服务器。'
  }else if(netMode==='lan'){
   $('guide').textContent='房主在本机双击「启动房主服务器.cmd」开服后，同局域网好友直接打开房主地址或点上方「直连房主」即可 1ms 零卡顿对战。'
  }else{
   $('guide').textContent='正在自动测速优选最近联机节点…'
   if(window.__srP2P?.probeBestRegion){
    window.__srP2P.probeBestRegion().then(info=>{
     if(!box.hidden&&!$('entry').hidden&&netMode!=='lan'&&info){
      const ms=info.rtt<9000?info.rtt+'ms':''
      $('guide').textContent='自动寻址：已优选 '+info.label+' 节点'+(ms?'（'+ms+'）':'')+' · 若同局域网建议切换上方「本地房主服务器」'
     }
    }).catch(()=>{})
   }
  }
  $('back').textContent='返回单人模式'
  if(!isTouch()){num.focus();num.select()}
  else {fitKeyboard();box.scrollTop=0}
 }
 function rejected(error){
  leave();open(error)
 }
 function waiting(phase){
  box.hidden=false
  const lost=phase==='lost',retry=phase==='retry'
  $('entry').hidden=true;$('waiting').hidden=false
  $('roomTitle').textContent=retry?'正在重新连接':lost?'对手连接中断':'等待对手加入'
  $('roomHint').textContent=retry?'连接中断，正在尝试恢复比赛。':lost?'比赛已暂停，给对手保留 30 秒席位。':'将下方链接发给好友，或让好友打开同一网址，输入这个房间号。'
  if(watching){$('roomTitle').textContent=retry?'观战重连中':'观战席 · 等待比赛';$('roomHint').textContent='双方就位后将自动进入转播。';$('selfReady').textContent='观战中'}
  $('roomCode').textContent=seat.code
  $('away').textContent=lost?'等待重连':retry?'重连中':'等待对手'
  $('link').textContent=invite
  $('copy').hidden=$('link').hidden=watching||lost||retry
  $('copy').textContent='复制邀请链接'
  $('back').textContent='退出房间'
 }
 function reconnect(){
  dispose()
  if(!seat)return rejected(local?'未连接到主机，请先运行「启动房主服务器.cmd」':'联机服务不可用，请检查网络后重试')
  if(!deadline)deadline=Date.now()+30000
  if(Date.now()>deadline)return rejected('重连超时，请重新输入房间号')
  waiting('retry')
  timer=setTimeout(()=>connect(seat.code),950)
 }
 async function connect(code){
  dispose()
  const request=attempt
  $('watch').disabled=$('join').disabled=true;$('join').textContent='正在优选节点…';$('roomError').textContent=''
  let bestRegion='apac'
  if(!isLanHost&&window.__srP2P?.probeBestRegion){
   try{
    const info=await Promise.race([window.__srP2P.probeBestRegion(),new Promise(r=>setTimeout(()=>r(window.__srP2P.bestRegion),900))])
    if(info?.region)bestRegion=info.region
   }catch{}
  }
  if(request!==attempt)return
  $('join').textContent='正在连接…'
  let ws
  try{ws=new WebSocket(url+'?code='+encodeURIComponent(code)+'&region='+encodeURIComponent(bestRegion))}catch{return reconnect()}
  socket=ws
  timer=setTimeout(()=>{if(socket===ws)reconnect()},5500)
  ws.onopen=()=>{if(socket!==ws)return;const pname=getPlayerName();if(pname)saveName(pname);net.send('join',{code,watch:watching,token:seat?.token,name:pname,...options})}
  ws.onclose=()=>{if(socket===ws)reconnect()}
  ws.onmessage=e=>{
   if(socket!==ws)return
   lastSeen=Date.now()
   const m=JSON.parse(e.data)
   if(m.type==='error')return rejected(m.reason)
   if(m.type==='highlight')return onClip(m.clip)
   if(m.type==='audience')return onAudience(m.count)
   if(m.type==='rtc'&&!watching){window.__srP2P?.onSignal(m.kind,m.data);return}
   if(m.type==='pong'&&typeof m.t==='number'&&m.t>0){
    const sample=Math.max(1,performance.now()-m.t);rttMs=rttMs===null?sample:rttMs*0.6+sample*0.4
    window.__srP2P?.setWsRtt(Math.round(rttMs))
    if(!window.__srP2P?.active)onPing?.(Math.round(rttMs))
    return
   }
   if(m.type==='joined'){
    clearTimeout(timer);deadline=0
    const rLbl=window.__srP2P?.regionLabel?.(m.region||bestRegion)||''
    $('roomRules').textContent=(m.bestOf===3?'三局两胜':'一局定胜负')+' · 每局 '+m.target+' 分'+(rLbl?' · '+rLbl+'节点':'')
    if(watching&&!m.watch)return rejected('当前服务器不支持观战')
    seat={code,token:m.token,watching};save(seat)
    if(location.hash&&!local)history.replaceState(null,'',location.pathname)
    invite=(m.address||base)+'#room='+code
    if(!watching)window.__srP2P?.onJoined(m.seat,code,{target:m.target,bestOf:m.bestOf},(tp,pl)=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:tp,...pl}))},update,onPing,m.region||bestRegion)
    if(!joined)begin(m.seat,code,m.names)
    else if(m.names)onNames?.(m.names)
    if($('selfReady'))$('selfReady').textContent=(m.names?.[m.seat]||getPlayerName()||'你')+' 已就位'
    joined=true
    net.send('ping',{t:performance.now()})
    heartbeat=setInterval(()=>{
     if(Date.now()-lastSeen>11500)reconnect()
     else net.send('ping',{t:performance.now()})
    },2000)
   }else if(m.type==='status'){
    if(m.names)onNames?.(m.names)
    if(m.phase==='paired'){
     box.hidden=true;paired();if(!watching)window.__srP2P?.onPaired()
    }else{window.__srP2P?.stop();waiting(m.phase)}
   }else if(m.type==='state'){
    if(watching)return update(m)
    window.__srP2P?.onServerState(m)
    if(!window.__srP2P?.active)update(m)
   }
  }
 }
 num.oninput=()=>{num.value=num.value.replace(/[^0-9]/g,'');$('roomError').textContent=''}
 $('random').onclick=()=>{
  num.value=String(Math.floor(Math.random()*900000)+100000)
  $('roomError').textContent='';if(!isTouch())num.focus()
 }
 $('entry').onsubmit=e=>{
  e.preventDefault()
  if($('join').disabled)return
  if(!valid(num.value)){$('roomError').textContent='请输入 6 位数字';num.focus();return}
  watching=e.submitter===$('watch')
  num.blur();unlock();connect(num.value)
 }
 $('exitRoom').onclick=$('back').onclick=$('leaveMatch').onclick=leave
 $('copy').onclick=async()=>{
  try{
   await navigator.clipboard.writeText(invite)
   $('copy').textContent='链接已复制'
  }catch{
   const range=document.createRange()
   range.selectNodeContents($('link'));getSelection().removeAllRanges();getSelection().addRange(range)
   $('copy').textContent=document.execCommand('copy')?'链接已复制':isTouch()?'长按下方链接复制':'按 Ctrl + C 复制'
  }
 }
 const inviteCode=new URLSearchParams(location.hash.slice(1)).get('room')
 let saved
 try{saved=JSON.parse(sessionStorage.getItem(key))}catch{}
 const reload=performance.getEntriesByType('navigation')[0]?.type==='reload'
 if(reload&&(saved?.token||saved?.watching)&&valid(saved.code)&&(!inviteCode||saved.code===inviteCode)){
  watching=!!saved.watching;seat=saved;num.value=seat.code;invite=base+'#room='+seat.code
  stop();waiting('retry');connect(seat.code)
 }else if(location.hash==='#online'){open()
 }else if(inviteCode&&valid(inviteCode)){
  num.value=inviteCode;open()
 }
 return net
}
