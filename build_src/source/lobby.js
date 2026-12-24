import lanCode from '../../local_host/lan-code.cjs'
import {isTouch} from './touch.js'
const $=id=>document.getElementById(id)
const local=location.protocol==='file:'
const isLanHost=local||/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname)
const base=local?`http://127.0.0.1:${lanCode.port}/`:location.origin+'/'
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
 const box=$('lobby'),num=$('number'),nameInput=$('playerName')
 const hash=new URLSearchParams(location.hash.slice(1))
 const loopback=['127.0.0.1','localhost'].includes(location.hostname)
 const hostCode=loopback&&lanCode.decode(hash.get('host'))?hash.get('host'):null
 const lanPage=isLanHost&&!local
 const direct=()=>local||netMode==='lan'||!!hostCode||(lanPage&&!loopback)
 const modeBtns=$('netMode').querySelectorAll('button')
 $('netMode').hidden=isLanHost
 function configure(){
  const lan=isLanHost||netMode==='lan'
  $('roomTitle').textContent=lan?'局域网直连':'联机与观战'
  $('roomHint').textContent=hostCode?'号码已自动生成，选好赛制即可开房。':lan?'连接同一 Wi-Fi，输入房主给的号码即可。':'输入 6 位房间号加入比赛或观战。首位玩家决定赛制。'
  $('rulesBox').hidden=lan&&!loopback
  $('random').hidden=lan&&!loopback||!!hostCode
  $('codeLabel').textContent=lan?'联机号码':'房间号'
  num.maxLength=lan?8:6;num.readOnly=!!hostCode
  num.setAttribute('aria-label',lan?'联机号码':'6 位房间号')
  if(hostCode)num.value=hostCode
  $('join').textContent=hostCode?'创建房间':'加入比赛'
  $('watch').hidden=!!hostCode
  $('hostDownload').hidden=isLanHost||!lan
  $('guide').textContent=hostCode?'开房后，把号码发给好友。':lan?'只有房主需要运行 Node.js，好友和观众直接输入号码。':'云端自动优选 · 支持 8 人观战'
  for(const x of modeBtns)x.setAttribute('aria-pressed',x.dataset.mode===netMode)
  window.__srP2P?.setMode?.(netMode)
 }
 for(const b of modeBtns)b.onclick=()=>{
  if($('join').disabled)return
  netMode=b.dataset.mode;num.value='';$('roomError').textContent='';configure();b.blur()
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
  $('entry').hidden=false;$('waiting').hidden=true
  $('watch').disabled=$('join').disabled=false
  $('roomError').textContent=error
  configure()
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
  if(seat.direct&&!lost&&!retry)$('roomHint').textContent='把下面的号码发给同一 Wi-Fi 下的好友，输入一次即可加入。'
  if(watching){$('roomTitle').textContent=retry?'观战重连中':'观战席 · 等待比赛';$('roomHint').textContent='双方就位后将自动进入转播。';$('selfReady').textContent='观战中'}
  $('roomCode').textContent=seat.code
  $('editHost').hidden=!hostCode||lost||retry||watching
  $('away').textContent=lost?'等待重连':retry?'重连中':'等待对手'
  $('link').textContent=invite
  $('copy').hidden=$('link').hidden=watching||lost||retry
  $('copy').textContent=seat.direct?'复制联机号码':'复制邀请链接'
  $('copyLink').hidden=!seat.direct||watching||lost||retry
  if(seat.direct)$('link').hidden=true
  $('back').textContent='退出房间'
 }
 function reconnect(){
  dispose()
  if(!seat&&direct())return rejected('未连上房主，请检查号码、同一 Wi-Fi 和房主服务器是否已启动。')
  if(!seat)return rejected('联机服务不可用，请检查网络后重试')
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
  const quick=seat?.direct??direct()
  const ip=quick&&lanCode.decode(code)
  if(quick&&!ip)return rejected('请输入房主显示的完整联机号码')
  if(!isLanHost&&!quick&&window.__srP2P?.probeBestRegion){
   try{
    const info=await Promise.race([window.__srP2P.probeBestRegion(),new Promise(r=>setTimeout(()=>r(window.__srP2P.bestRegion),900))])
    if(info?.region)bestRegion=info.region
   }catch{}
  }
  if(request!==attempt)return
  $('join').textContent='正在连接…'
  let ws
  const target=quick&&!lanPage?`ws://${ip}:${lanCode.port}/play`:url
  try{ws=new WebSocket(target+'?code='+encodeURIComponent(code)+'&region='+encodeURIComponent(bestRegion))}catch{return reconnect()}
  socket=ws
  timer=setTimeout(()=>{if(socket===ws)reconnect()},5500)
  ws.onopen=()=>{if(socket!==ws)return;const pname=getPlayerName();if(pname)saveName(pname);net.send('join',{code,direct:quick,watch:watching,token:seat?.token,name:pname,...options})}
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
    const rLbl=quick?'':window.__srP2P?.regionLabel?.(m.region||bestRegion)||''
    $('roomRules').textContent=(m.bestOf===3?'三局两胜':'一局定胜负')+' · 每局 '+m.target+' 分'+(rLbl?' · '+rLbl+'节点':'')
    if(watching&&!m.watch)return rejected('当前服务器不支持观战')
    seat={code,token:m.token,watching,direct:quick};save(seat)
    if(location.hash&&!local&&!hostCode)history.replaceState(null,'',location.pathname)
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
  const ip=lanCode.decode(num.value)
  if(direct() ? !ip : !valid(num.value)){
   $('roomError').textContent=direct()?'请输入房主显示的完整联机号码':'请输入 6 位数字'
   num.focus();return
  }
  watching=e.submitter===$('watch')
  if((netMode==='lan'&&!isLanHost)||(lanPage&&!loopback&&ip!==location.hostname)){
   // Navigate rather than mixing an HTTPS cloud page with a plain LAN socket.
   location.href=`http://${ip}:${lanCode.port}/#${watching?'view':'play'}=${num.value}`
   return
  }
  num.blur();unlock();connect(num.value)
 }
 $('exitRoom').onclick=$('back').onclick=$('leaveMatch').onclick=leave
 async function copyInvite(button,numberOnly){
  const text=numberOnly?seat.code:invite,done=numberOnly?'号码已复制':'链接已复制'
  try{
   await navigator.clipboard.writeText(text)
   button.textContent=done
  }catch{
   const el=$(numberOnly?'roomCode':'link');el.hidden=false
   const range=document.createRange()
   range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range)
   button.textContent=document.execCommand('copy')?done:isTouch()?'长按复制':'按 Ctrl + C 复制'
  }
 }
 $('copy').onclick=()=>copyInvite($('copy'),seat.direct)
 $('copyLink').onclick=()=>copyInvite($('copyLink'),false)
 $('editHost').onclick=()=>{leave();open()}
 const autoCode=hash.get('view')||hash.get('play')
 const inviteCode=hash.get('room')
 const validEntry=code=>valid(code)||(isLanHost&&!!lanCode.decode(code))
 let saved
 try{saved=JSON.parse(sessionStorage.getItem(key))}catch{}
 const reload=performance.getEntriesByType('navigation')[0]?.type==='reload'
 if(reload&&(saved?.token||saved?.watching)&&validEntry(saved.code)&&(!inviteCode||saved.code===inviteCode)&&(!hostCode||saved.code===hostCode)){
  watching=!!saved.watching;seat=saved;num.value=seat.code;invite=base+'#room='+seat.code
  stop();waiting('retry');connect(seat.code)
 }else if(hostCode||(lanPage&&autoCode&&lanCode.decode(autoCode)===location.hostname)){
  open();num.value=hostCode||autoCode;watching=!hostCode&&hash.has('view');connect(num.value)
 }else if(location.hash==='#online'){open()
 }else if(inviteCode&&validEntry(inviteCode)){
  num.value=inviteCode;open()
 }
 return net
}
