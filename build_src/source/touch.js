const $=id=>document.getElementById(id)
export const isTouch=()=>document.documentElement.classList.contains('touch')
function enable(){
 document.documentElement.classList.add('touch')
}
if(navigator.maxTouchPoints>0||matchMedia('(any-pointer: coarse)').matches)enable()
window.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')enable()},{capture:true,passive:true})

// Track fingers independently. Pointer capture keeps a drag alive beyond the pad.
export function touchInput({allowed,unlock,changed}){
 const area=$('touchPad'),stick=$('stick'),knob=$('knob')
 let owner=null,cx=0,cy=0,radius=1,x=0,z=0
 const strikes=new Map()
 const keys=new Set()
 const shots=[...area.querySelectorAll('[data-code]')]
 function sync(tap,rel){
  keys.clear()
  if(x)keys.add(x>0?'ArrowRight':'ArrowLeft')
  if(z)keys.add(z>0?'ArrowDown':'ArrowUp')
  for(const {code,assist} of strikes.values()){
   keys.add(code)
   if(assist)keys.add('Space')
  }
  for(const button of shots)button.classList.toggle('pressed',keys.has(button.dataset.code))
  changed(tap,rel)
 }
 function steer(e){
  const dx=e.clientX-cx,dz=e.clientY-cy
  const d=Math.hypot(dx,dz)
  const k=Math.min(1,radius/Math.max(1,d))
  knob.style.transform='translate('+dx*k+'px,'+dz*k+'px)'
  const dir=(n,prev)=>d>radius*.21&&Math.abs(n)/d>(prev ? .32 : .44)?Math.sign(n):0
  const nx=dir(dx,x),nz=dir(dz,z)
  if(nx!==x||nz!==z){x=nx;z=nz;sync()}
 }
 function center(){
  owner=null;x=z=0
  stick.classList.remove('pressed')
  knob.style.transform=''
 }
 function release(e){
  let rel=null
  if(e.pointerId===owner)center()
  else{
   const old=strikes.get(e.pointerId)
   if(!old)return
   rel=old.code
   strikes.delete(e.pointerId)
  }
  sync(null,rel)
 }
 area.addEventListener('pointerdown',e=>{
  if(!allowed()||e.button!==0)return
  const target=e.target.closest('#stick,[data-code]')
  if(!target)return
  e.preventDefault()
  unlock()
  if(target===stick){
   if(owner!==null)return
   const rect=stick.getBoundingClientRect()
   owner=e.pointerId;cx=rect.left+rect.width/2;cy=rect.top+rect.height/2;radius=rect.width*.31
   stick.classList.add('pressed')
   steer(e)
  }else{
   const code=target.dataset.code
   strikes.set(e.pointerId,{code,assist:code==='Space'})
   sync(code)
  }
  target.setPointerCapture(e.pointerId)
 })
 area.addEventListener('pointermove',e=>{
  if(e.pointerId===owner)return steer(e)
  const active=strikes.get(e.pointerId)
  if(!active)return
  const code=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-code]')?.dataset.code
  if(code&&active.code!==code){
   const prev=active.code
   active.code=code
   if(code==='Space')active.assist=true
   sync(code,prev==='KeyK'?'KeyK':null)
  }
 })
 for(const name of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(name,release)
 area.addEventListener('contextmenu',e=>e.preventDefault())
 return {
  keys,
  clear(){
   center();keys.clear();strikes.clear()
   for(const b of shots)b.classList.remove('pressed')
  }
 }
}
