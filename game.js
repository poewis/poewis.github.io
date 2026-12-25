'use strict';
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: true, xrCompatible: true });
const V = {
  add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]], sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],
  mul:(a,s)=>[a[0]*s,a[1]*s,a[2]*s], dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], len:a=>Math.hypot(a[0],a[1],a[2])
};
const rotY = (p,a)=>{const c=Math.cos(a),s=Math.sin(a);return [c*p[0]+s*p[2],p[1],-s*p[0]+c*p[2]];};

/* ---------- level: every solid is an axis-aligned box ---------- */
const solids = [], deco = [];
function box(list,x,y,z,w,h,d,col){ list.push({c:[x,y,z],h:[w/2,h/2,d/2],col}); }
const GRASS=[.25,.5,.22], BARK=[.42,.27,.16], LEAF=[.16,.42,.24], STONE=[.5,.52,.56], WOOD=[.66,.47,.25];
box(solids,0,-.5,0,40,1,40,GRASS);
for (const [x,z,w,d] of [[0,-20,40,1],[0,20,40,1],[-20,0,1,40],[20,0,1,40]]) box(solids,x,3,z,w,6,d,STONE);
for (const [x,z,h] of [[-6,-6,7],[7,-5,8],[-8,7,6],[6,8,7],[0,-12,9],[-14,-2,8],[14,3,6],[1,13,8],[-13,-13,6],[13,-13,7],[-13,13,7],[13,13,9]]) {
  box(solids,x,h/2,z,1.1,h,1.1,BARK); box(solids,x,h+.5,z,3.6,1,3.6,LEAF); box(deco,x,h+1.4,z,2.2,.8,2.2,LEAF);
}
for (const [x,y,z,w,h,d] of [[-6,2.6,-3.6,2.6,.3,3.6],[3.5,.45,-2,1.6,.9,1.6],[5,1,-3.6,1.6,2,1.6],[7,3.2,-2.4,3,.3,3.4],
  [-3,.35,5,2,.7,2],[-5,.75,6.5,1.8,1.5,1.8],[-8,3,4.6,3,.3,3],[0,3,-9.5,3,.3,3],[10,1.5,4,.6,3,5],[-10,1.2,-8,5,2.4,.6],[0,.3,-6,4,.6,1]])
  box(solids,x,y,z,w,h,d,WOOD);

/* push a sphere out of all solids; returns {p, n} where n is the last contact normal or null */
function resolve(p, r){
  let n=null; p=p.slice();
  for (let it=0; it<3; it++) for (const s of solids) {
    const q=[0,1,2].map(i=>Math.max(s.c[i]-s.h[i], Math.min(p[i], s.c[i]+s.h[i])));
    const d=V.sub(p,q), l=V.len(d);
    if (l>=r) continue;
    if (l>1e-6) { n=V.mul(d,1/l); p=V.add(q,V.mul(n,r)); }
    else { // centre inside the box: leave through the nearest face
      let best=1e9, ax=0, sg=1;
      for (let i=0;i<3;i++) for (const g of [-1,1]) { const depth=s.h[i]-g*(p[i]-s.c[i]); if (depth<best){best=depth;ax=i;sg=g;} }
      n=[0,0,0]; n[ax]=sg; p[ax]=s.c[ax]+sg*(s.h[ax]+r);
    }
  }
  return {p,n};
}
/* move a sphere in small steps so fast swings cannot pass through walls */
function sweep(from, to, r){
  const steps=Math.min(40, Math.max(1, Math.ceil(V.len(V.sub(to,from))/(r*.8))));
  let p=from.slice();
  for (let i=1;i<=steps;i++) {
    const next=V.add(p, V.mul(V.sub(to,p), 1/(steps-i+1)));
    const h=resolve(next,r); if (h.n) return h; p=next;
  }
  return {p,n:null};
}

/* ---------- player ---------- */
const DROP=.45; // sit the player lower so hands reach the ground without a deep squat
const HAND_R=.09, BODY_R=.22, GRAV=9.8, MAX_SPEED=8, BOOST=1.15;
const player={origin:[0,0,0], yaw:0, vel:[0,0,0], head:[0,1.6,0], hands:[newHand(),newHand()], history:[]};
function newHand(){ return {pos:[0,1,0], anchor:null, n:null, tracked:false}; }
const toWorld = local => V.add(rotY(local, player.yaw), player.origin);
function respawn(){ player.origin=[0,0,0]; player.vel=[0,0,0]; player.history=[]; for (const h of player.hands){h.anchor=null;h.tracked=false;} }

/* headLocal / handLocals are in tracking space (metres, floor at y=0) */
function stepPlayer(headLocal, handLocals, dt, buzz){
  const before=player.origin.slice(), wasTouching=player.hands.some(h=>h.anchor);
  if (!wasTouching) {
    player.vel[1]-=GRAV*dt;
    player.origin=V.add(player.origin, V.mul(player.vel,dt));
  }
  let fix=[0,0,0], n=0;
  player.hands.forEach((h,i)=>{
    if (!handLocals[i]) { h.anchor=null; h.tracked=false; return; }
    const want=toWorld(handLocals[i]);
    const shoulder=V.add(toWorld(headLocal),[0,-.25,0]);
    if (!h.tracked) { h.pos=resolve(want,HAND_R).p; h.tracked=true; }
    if (h.anchor) { // let go when the real hand pulls off the surface or goes too far
      if (V.dot(V.sub(want,h.anchor),h.n)>.015 || V.len(V.sub(h.anchor,shoulder))>1.5) h.anchor=null;
    }
    if (!h.anchor) {
      const hit=sweep(h.pos,want,HAND_R);
      if (hit.n && V.len(V.sub(hit.p,shoulder))<1.5) { h.anchor=hit.p; h.n=hit.n; if (buzz) buzz(i); }
      else h.pos=want;
    }
    if (h.anchor) { h.pos=h.anchor; fix=V.add(fix,V.sub(h.anchor,want)); n++; }
  });
  if (n) player.origin=V.add(player.origin, V.mul(fix,1/n));

  // keep the head and chest out of walls
  for (const drop of [0,-.45]) {
    const c=V.add(toWorld(headLocal),[0,drop,0]);
    if (c[1]<BODY_R && drop) continue;
    const hit=resolve(c,BODY_R);
    if (hit.n) {
      player.origin=V.add(player.origin, V.sub(hit.p,c));
      const into=V.dot(player.vel,hit.n); if (into<0) player.vel=V.sub(player.vel,V.mul(hit.n,into));
    }
  }
  if (player.origin[1]<0) { player.origin[1]=0; if (player.vel[1]<0) player.vel[1]=0; }
  if (player.origin[1]<.001 && !n) { const k=Math.exp(-8*dt); player.vel[0]*=k; player.vel[2]*=k; }

  if (n) { // while pushing, remember body speed; it becomes the launch speed on release
    player.history.push(V.mul(V.sub(player.origin,before),1/dt));
    if (player.history.length>5) player.history.shift();
    let v=player.history.reduce(V.add,[0,0,0]); v=V.mul(v, BOOST/player.history.length);
    const s=V.len(v); if (s>MAX_SPEED) v=V.mul(v,MAX_SPEED/s);
    player.vel=v;
  } else player.history=[];
  player.head=toWorld(headLocal);
  if (player.origin[1]<-10 || Math.abs(player.head[0])>25 || Math.abs(player.head[2])>25) respawn();
}

/* ---------- tag game against bots (one runner is "it") ---------- */
const bots=[[-4,-8,[.95,.75,.2]],[8,6,[.3,.7,.95]],[-9,3,[.8,.4,.9]],[4,-14,[.95,.95,.9]]].map(([x,z,col])=>
  ({p:[x,.4,z], vy:0, col, ground:true, dir:Math.random()*6.28, think:0}));
const game={it:0, cool:5, time:0, best:0, tags:0, msg:''};  // it: -1 = player, else bot index
function setIt(who){
  if (who===-1) game.time=0;
  game.it=who; game.cool=3; beep(who===-1?180:660);
}
function stepGame(dt){
  game.cool=Math.max(0,game.cool-dt);
  if (game.it!==-1) { game.time+=dt; game.best=Math.max(game.best,game.time); }
  bots.forEach((b,i)=>{
    const isIt=game.it===i;
    const target = isIt ? player.head : (game.it===-1 ? player.head : bots[game.it].p);
    const dx=target[0]-b.p[0], dz=target[2]-b.p[2], dist=Math.hypot(dx,dz);
    b.think-=dt;
    if (b.think<=0) {
      b.think=.35+Math.random()*.4;
      if (isIt) b.dir=Math.atan2(dx,dz)+(Math.random()-.5)*.3;
      else if (dist<8) b.dir=Math.atan2(-dx,-dz)+(Math.random()-.5)*1.4;
      else b.dir+=(Math.random()-.5)*2;
      if (b.ground && (Math.random()<.2 || (isIt && target[1]-b.p[1]>1))) { b.vy=5.5; b.ground=false; }
    }
    const speed = (isIt && game.cool>0) ? 0 : (isIt?2.9:2.5);
    b.vy-=GRAV*dt;
    const want=[b.p[0]+Math.sin(b.dir)*speed*dt, b.p[1]+b.vy*dt, b.p[2]+Math.cos(b.dir)*speed*dt];
    const hit=resolve(want,.4);
    b.ground=false;
    if (hit.n) {
      if (hit.n[1]>.7) { b.vy=0; b.ground=true; }
      else if (Math.abs(hit.n[1])<.5) { b.vy=Math.max(b.vy,3.5); b.think=Math.min(b.think,.2); if (!isIt) b.dir+=1.6; }
      else b.vy=Math.min(b.vy,0);
    }
    b.p=hit.p;
    if (Math.abs(b.p[0])>19||Math.abs(b.p[2])>19||b.p[1]>12) { b.p=[0,.4,-3]; b.vy=0; }
  });
  if (game.cool>0) return;
  const points=[player.head, V.add(player.head,[0,-.6,0]), ...player.hands.filter(h=>h.tracked).map(h=>h.pos)];
  if (game.it===-1) {
    const j=bots.findIndex(b=>player.hands.some(h=>h.tracked && V.len(V.sub(h.pos,b.p))<.55));
    if (j>=0) { game.tags++; game.time=0; setIt(j); }
  } else {
    const me=bots[game.it];
    if (points.some(p=>V.len(V.sub(p,me.p))<.55)) setIt(-1);
    else { const j=bots.findIndex((b,i)=>i!==game.it && V.len(V.sub(b.p,me.p))<.85); if (j>=0) setIt(j); }
  }
}

/* ---------- sound ---------- */
let audio=null;
function beep(f,len=.18,vol=.15){
  if (!audio) return;
  const o=audio.createOscillator(), g=audio.createGain();
  o.type='triangle'; o.frequency.value=f; g.gain.setValueAtTime(vol,audio.currentTime);
  g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+len);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime+len);
}
function startAudio(){ try { audio=audio||new AudioContext(); audio.resume(); } catch(e){} }

/* ---------- rendering ---------- */
function mul4(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;}
function rigInverse(){ // world -> tracking space
  const c=Math.cos(player.yaw), s=Math.sin(player.yaw), t=rotY(V.mul(player.origin,-1),-player.yaw);
  if (xr) t[1]+=DROP;
  return new Float32Array([c,0,s,0, 0,1,0,0, -s,0,c,0, t[0],t[1],t[2],1]);
}
function program(vs,fs){
  const p=gl.createProgram();
  for (const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
    const sh=gl.createShader(type); gl.shaderSource(sh,'#version 300 es\nprecision mediump float;\n'+src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p,sh);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
const prog=program(`layout(location=0) in vec3 p; layout(location=1) in vec3 n; uniform mat4 vp; uniform vec3 at, size, col; uniform float yaw;
out vec3 vc; out float vd;
void main(){ float c=cos(yaw), s=sin(yaw); mat3 r=mat3(c,0,-s, 0,1,0, s,0,c);
 vec3 w=at+r*(p*size); vec3 wn=r*n; float l=.62+.38*max(dot(wn,normalize(vec3(.4,.9,.25))),0.);
 vc=col*l; gl_Position=vp*vec4(w,1); vd=gl_Position.w; }`,
`in vec3 vc; in float vd; out vec4 o; void main(){ o=vec4(mix(vc,vec3(.55,.75,.9),clamp((vd-12.)/40.,0.,.75)),1); }`);
const textProg=program(`layout(location=0) in vec3 p; uniform mat4 vp; uniform vec3 at, right, up; out vec2 uv;
void main(){ uv=vec2(p.x+.5,.5-p.y); gl_Position=vp*vec4(at+right*p.x+up*p.y,1); }`,
`in vec2 uv; uniform sampler2D t; out vec4 o; void main(){ o=texture(t,uv); }`);
const verts=[];
for (let ax=0;ax<3;ax++) for (const g of [-1,1]) {
  const n=[0,0,0]; n[ax]=g;
  const corners=[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]];
  for (const [a,b] of corners) { const p=[0,0,0]; p[ax]=g*.5; p[(ax+1)%3]=a*.5; p[(ax+2)%3]=b*.5*g; verts.push(...p,...n); }
}
function makeVao(data,stride){
  const v=gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride*4,0);
  if (stride===6) { gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12); }
  return v;
}
const cube=makeVao(verts,6), quad=makeVao([-.5,-.5,0, .5,-.5,0, .5,.5,0, -.5,-.5,0, .5,.5,0, -.5,.5,0],3);
const U={}; for (const k of ['vp','at','size','col','yaw']) U[k]=gl.getUniformLocation(prog,k);
const T={}; for (const k of ['vp','at','right','up']) T[k]=gl.getUniformLocation(textProg,k);
const sign=document.createElement('canvas'); sign.width=512; sign.height=256;
const tex=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,tex);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
let signText='';
function updateSign(){
  const lines=[game.it===-1?"YOU'RE IT!":'RUN!', game.it===-1?'Touch a sprite':'Survived '+Math.floor(game.time)+'s',
    'Best '+Math.floor(game.best)+'s   Tags '+game.tags];
  if (lines.join()===signText) return; signText=lines.join();
  const c=sign.getContext('2d'); c.fillStyle=game.it===-1?'#a3262a':'#1d4b37'; c.fillRect(0,0,512,256);
  c.fillStyle='#fff'; c.textAlign='center';
  lines.forEach((l,i)=>{ c.font='bold '+(i?40:72)+'px sans-serif'; c.fillText(l,256,90+i*65); });
  gl.bindTexture(gl.TEXTURE_2D,tex); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sign);
}
function cubeAt(at,size,col,yaw=0){ gl.uniform3fv(U.at,at); gl.uniform3fv(U.size,size); gl.uniform3fv(U.col,col); gl.uniform1f(U.yaw,yaw); gl.drawArrays(gl.TRIANGLES,0,36); }
const RED=[.95,.18,.15], SKIN=[.45,.85,.65];
function draw(vp){
  gl.useProgram(prog); gl.bindVertexArray(cube); gl.uniformMatrix4fv(U.vp,false,vp);
  for (const s of solids.concat(deco)) cubeAt(s.c, V.mul(s.h,2), s.col);
  bots.forEach((b,i)=>{ // leaf sprites: cube body, sprout, two eyes
    const col=game.it===i?RED:b.col, f=[Math.sin(b.dir),0,Math.cos(b.dir)], r=[f[2],0,-f[0]];
    cubeAt(b.p,[.6,.6,.6],col,b.dir);
    cubeAt(V.add(b.p,[0,.42,0]),[.08,.26,.08],LEAF,b.dir); cubeAt(V.add(b.p,[0,.58,0]),[.3,.06,.16],LEAF,b.dir);
    for (const k of [-.13,.13]) cubeAt(V.add(b.p,V.add(V.mul(f,.31),V.add(V.mul(r,k),[0,.08,0]))),[.1,.13,.03],[.05,.05,.08],b.dir);
    for (const k of [-.42,.42]) cubeAt(V.add(b.p,V.add(V.mul(r,k),[0,-.12,0])),[.16,.16,.16],col,b.dir);
  });
  for (const h of player.hands) if (h.tracked) cubeAt(h.pos,[.13,.13,.13],game.it===-1?RED:SKIN,player.yaw);
  gl.useProgram(textProg); gl.bindVertexArray(quad); gl.uniformMatrix4fv(T.vp,false,vp); gl.bindTexture(gl.TEXTURE_2D,tex);
  const board=(at,right,up)=>{ gl.uniform3fv(T.at,at); gl.uniform3fv(T.right,right); gl.uniform3fv(T.up,up); gl.drawArrays(gl.TRIANGLES,0,6); };
  board([0,2.6,-5.4],[3,0,0],[0,1.5,0]);
  const l=player.hands[0]; if (l.tracked && xr) board(V.add(l.pos,[0,.14,0]), rotY([.2,0,0],player.yaw), [0,.1,0]);
}
function clear(){ gl.clearColor(.55,.75,.9,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); }

/* ---------- VR ---------- */
let xr=null, refSpace=null, last=0, turned=false;
function xrFrame(t,frame){
  const s=frame.session; s.requestAnimationFrame(xrFrame);
  const dt=Math.min(.033, Math.max(.001,(t-last)/1000)); last=t;
  const pose=frame.getViewerPose(refSpace); if (!pose) return;
  const hp=pose.transform.position, head=[hp.x,hp.y-DROP,hp.z], hands=[null,null], pads=[null,null];
  let turn=0, clicks=0;
  for (const src of s.inputSources) {
    const i=src.handedness==='left'?0:src.handedness==='right'?1:-1; if (i<0||!src.gripSpace) continue;
    const p=frame.getPose(src.gripSpace,refSpace); if (p) { const q=p.transform.position; hands[i]=[q.x,q.y-DROP,q.z]; }
    const gp=src.gamepad; pads[i]=gp;
    if (gp) { if (i===1) turn=gp.axes[2]||0; if (gp.buttons[3]&&gp.buttons[3].pressed) clicks++; }
  }
  if (Math.abs(turn)<.3) turned=false;
  else if (!turned && Math.abs(turn)>.7) { // snap turn around the head
    turned=true; const before=toWorld(head), a=-Math.sign(turn)*Math.PI/4;
    player.yaw+=a; player.origin=V.add(player.origin,V.sub(before,toWorld(head))); player.vel=rotY(player.vel,a);
    for (const h of player.hands){h.anchor=null;h.tracked=false;}
  }
  if (clicks===2) respawn();
  stepPlayer(head,hands,dt,i=>{ const a=pads[i]&&pads[i].hapticActuators; if (a&&a[0]) a[0].pulse(.35,30); beep(110,.05,.08); });
  stepGame(dt); updateSign();
  const layer=s.renderState.baseLayer; gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer); clear();
  const world=rigInverse();
  for (const view of pose.views) {
    const v=layer.getViewport(view); gl.viewport(v.x,v.y,v.width,v.height);
    draw(mul4(mul4(view.projectionMatrix,view.transform.inverse.matrix),world));
  }
}
const btn=document.getElementById('vr'), ui=document.getElementById('ui');
async function enterVR(){
  startAudio();
  try {
    const s=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']});
    await gl.makeXRCompatible();
    s.updateRenderState({baseLayer:new XRWebGLLayer(s,gl),depthNear:.05,depthFar:100});
    refSpace=await s.requestReferenceSpace('local-floor');
    xr=s; respawn(); ui.style.display='none'; last=performance.now();
    s.addEventListener('end',()=>{ xr=null; ui.style.display=''; player.yaw=0; respawn(); requestAnimationFrame(flat); });
    s.requestAnimationFrame(xrFrame);
  } catch(e) { btn.textContent='Could not start VR: '+e.message; }
}
btn.onclick=enterVR;
if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok=>{ btn.disabled=!ok; btn.textContent=ok?'Enter VR':'No VR headset found'; });
else btn.textContent='No VR in this browser';

/* ---------- flat preview ---------- */
const keys={}; addEventListener('keydown',e=>{keys[e.code]=true;startAudio();}); addEventListener('keyup',e=>keys[e.code]=false);
let prev=performance.now(), pitch=0;
function flat(t){
  if (xr) return; requestAnimationFrame(flat);
  const dt=Math.min(.033,Math.max(.001,(t-prev)/1000)); prev=t;
  player.yaw+=((keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0))*2*dt;
  pitch=Math.max(-1.2,Math.min(1.2,pitch+((keys.ArrowUp?1:0)-(keys.ArrowDown?1:0))*1.5*dt));
  const move=rotY([(keys.KeyD?1:0)-(keys.KeyA?1:0),0,(keys.KeyS?1:0)-(keys.KeyW?1:0)],player.yaw);
  player.vel[0]=move[0]*3.5; player.vel[2]=move[2]*3.5;
  if (keys.Space && Math.abs(player.vel[1])<.4) player.vel[1]=5;
  stepPlayer([0,1.6,0],[null,null],dt); stepGame(dt); updateSign();
  if (canvas.width!==innerWidth||canvas.height!==innerHeight){canvas.width=innerWidth;canvas.height=innerHeight;}
  gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.viewport(0,0,canvas.width,canvas.height); clear();
  const f=1/Math.tan(.65), n=.05, far=100;
  const P=new Float32Array([f*canvas.height/canvas.width,0,0,0, 0,f,0,0, 0,0,(far+n)/(n-far),-1, 0,0,2*far*n/(n-far),0]);
  const c=Math.cos(pitch), s=Math.sin(pitch);
  const view=new Float32Array([1,0,0,0, 0,c,-s,0, 0,s,c,0, 0,-1.6*c,1.6*s,1]);
  draw(mul4(mul4(P,view),rigInverse()));
}
requestAnimationFrame(flat);
if ('serviceWorker' in navigator && location.protocol==='https:') navigator.serviceWorker.register('sw.js');
// installed app: go straight into VR (if the browser refuses, the button stays)
if (matchMedia('(display-mode: standalone)').matches && navigator.xr)
  navigator.xr.isSessionSupported('immersive-vr').then(ok=>{ if (ok) enterVR(); });
