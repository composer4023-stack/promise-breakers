(function(){
 const base=new URL('.',document.currentScript.src);let pending,active=false;
 function preload(){return pending ||= new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Door image load failed'));img.src=new URL('door_spritesheet.png',base).href;}).catch(e=>{pending=null;throw e;});}
 async function play({onReveal=()=>{},sound=true,volume=.55,reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches}={}){
  if(active)return false;active=true;let layer,audio,revealed=false;
  async function reveal(){if(!revealed){revealed=true;await onReveal();}}
  try{if(reducedMotion){await reveal();return true;}
   const sheet=await preload();
   layer=document.createElement('div');layer.setAttribute('aria-hidden','true');Object.assign(layer.style,{position:'fixed',inset:'0',width:'100vw',height:'100dvh',zIndex:'2147483647',background:'#100a0c',overflow:'hidden',pointerEvents:'auto'});
   const canvas=document.createElement('canvas');Object.assign(canvas.style,{width:'100%',height:'100%',display:'block'});layer.append(canvas);document.body.append(layer);const ctx=canvas.getContext('2d');
   function draw(i,zoom=1){const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,2);if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}ctx.setTransform(dpr,0,0,dpr,0,0);ctx.imageSmoothingEnabled=false;ctx.fillStyle='#100a0c';ctx.fillRect(0,0,w,h);const s=Math.max(w/420,h/272)*zoom;ctx.drawImage(sheet,(i%4)*420,Math.floor(i/4)*272,420,272,(w-420*s)/2,(h-272*s)/2,420*s,272*s);}
   draw(0);if(sound){audio=new Audio(new URL('door_open.wav',base));audio.volume=Math.max(0,Math.min(1,volume));audio.play().catch(()=>{});}
   const start=performance.now();await new Promise(resolve=>{function tick(now){const t=now-start;const i=Math.min(11,Math.max(0,Math.floor((t-160)/85)+1));draw(i,1+Math.max(0,Math.min(1,(t-1050)/420))*.42);if(t<1470)requestAnimationFrame(tick);else resolve();}requestAnimationFrame(tick);});
   await reveal();if(layer.animate){const anim=layer.animate([{opacity:1},{opacity:0}],{duration:300,fill:'forwards'});await anim.finished.catch(()=>{});}return true;
  }finally{layer?.remove();active=false;}
 }
 window.DoorVFX={preload,play};
})();
