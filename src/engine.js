import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, ClampToEdgeWrapping, Clock, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, FogExp2, Group, HalfFloatType, HemisphereLight, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, LinearEncoding, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MultiplyBlending, NoToneMapping, Object3D, PMREMGenerator, PerspectiveCamera, PlaneGeometry, PointLight, Points, PointsMaterial, Raycaster, RepeatWrapping, Scene, ShaderMaterial, Shape, SphereGeometry, SpotLight, Sprite, SpriteMaterial, TextureLoader, TorusGeometry, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer, sRGBEncoding,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { createWet, hideFromMirror, NO_MIRROR } from "./wet.js";
import { createCity, STYLE } from "./city.js";
import { carGeometry, CAR_KINDS, CAR_COLORS } from "./cars.js";
import { DATA, KIND, N, pad } from "./data.js";
import { SECTIONS, COURSE, TURNS, GANTRIES, CROSSINGS, STOPS, END_S as END, ROAD_S0, ROAD_S1, nearestStop, stopAtOrBefore, stopAtOrAfter } from "./course.js";

// named imports (not `import * as`) so the unused parts of three.js are tree-shaken out of the bundle
const THREE = { AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, ClampToEdgeWrapping, Clock, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, FogExp2, Group, HalfFloatType, HemisphereLight, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, LinearEncoding, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MultiplyBlending, NoToneMapping, Object3D, PMREMGenerator, PerspectiveCamera, PlaneGeometry, PointLight, Points, PointsMaterial, Raycaster, RepeatWrapping, Scene, ShaderMaterial, Shape, SphereGeometry, SpotLight, Sprite, SpriteMaterial, TextureLoader, TorusGeometry, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer, sRGBEncoding, EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, BufferGeometryUtils };

export function createEngine(host, onState, onProgress, onReady, opts={}){
  const T = THREE;
  const Lc = hex => new T.Color(hex).convertSRGBToLinear();
  const W0 = () => host.clientWidth || innerWidth, H0 = () => host.clientHeight || innerHeight;
  const small = Math.min(innerWidth, innerHeight) < 700;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(opts.tier==="none") throw new Error("no hardware WebGL");
  // LOW (integrated / mobile GPUs): no bloom, no real lamp or headlight lights, no clearcoat,
  // lighter rain and fireworks, lower resolution. The look leans on the additive fakes that are already there.
  const LOW = opts.tier==="low";

  const renderer = new T.WebGLRenderer({antialias:false, powerPreference:LOW?"default":"high-performance", stencil:false});
  // render resolution adapts to the frame rate (see "Adaptive resolution" in the loop)
  // start sharp (native pixels, up to 2x on high) and only step down if frames are slow: blur is the
  // most visible cost, so the low tier sheds effects first and keeps resolution near native
  const DPR = window.devicePixelRatio || 1, QMAX = Math.min(DPR, LOW ? 1 : 2), QMIN = Math.min(QMAX, 0.75);
  let PR = QMAX;
  renderer.setPixelRatio(PR);
  renderer.setSize(W0(), H0());
  renderer.outputEncoding = T.LinearEncoding;
  renderer.toneMapping = T.NoToneMapping;
  host.appendChild(renderer.domElement);
  const maxAniso = Math.min(LOW ? 4 : 8, renderer.capabilities.getMaxAnisotropy());

  const scene = new T.Scene();
  const FOG = Lc("#141c33"), FOG_D = 0.0058;
  // catalogue billboards: overhead, this far past their stop, bottom edge high enough to clear traffic
  const BB_W=12, BB_H=6.75, BB_AHEAD=14, BB_Y=5.8;
  scene.fog = new T.FogExp2(FOG, FOG_D);
  const camera = new T.PerspectiveCamera(40, W0()/H0(), 0.1, 3200); camera.layers.enable(NO_MIRROR);
  // wet road: phones and the low tier on small screens keep the painted reflections only
  const wet = createWet(renderer, scene, camera, {on:renderer.capabilities.isWebGL2&&!small, scale:LOW?0.3:0.5});
  const city = createCity(scene, {FOG, FOG_D, LOW, maxAniso});

  /* Environment reflections: dark dome with sodium and moon softboxes */
  const pmrem = new T.PMREMGenerator(renderer);
  const es = new T.Scene();
  es.add(new T.Mesh(new T.SphereGeometry(60,32,16), new T.MeshBasicMaterial({color:Lc("#0a1124"), side:T.BackSide})));
  const strip = (w,h,c,x,y,z,rx,ry) => { const m = new T.Mesh(new T.PlaneGeometry(w,h), new T.MeshBasicMaterial({color:c, side:T.DoubleSide})); m.position.set(x,y,z); m.rotation.set(rx||0, ry||0, 0); es.add(m); };
  strip(1.4,90,new T.Color().setRGB(6,2.8,0.9), 7,22,0, Math.PI/2);
  strip(1.4,90,new T.Color().setRGB(6,2.8,0.9),-7,22,0, Math.PI/2);
  strip(22,7,new T.Color().setRGB(1.6,1.9,2.7), 0,30,-6, Math.PI/2);
  strip(110,9,new T.Color().setRGB(0.55,0.26,0.08), 52,5,0, 0,-Math.PI/2);
  strip(110,7,new T.Color().setRGB(0.12,0.17,0.32),-52,7,0, 0, Math.PI/2);
  const envTex = pmrem.fromScene(es, 0.02).texture;
  scene.environment = envTex;

  const hemi = new T.HemisphereLight(Lc("#4a64a8"), Lc("#1a130c"), 0.6); scene.add(hemi);
  const moonDir = new T.Vector3(-0.62,0.2,-0.76).normalize();
  const dl = new T.DirectionalLight(Lc("#a8bbff"), 0.55); dl.position.copy(moonDir).multiplyScalar(100); scene.add(dl);

  /* Sky, stars, moon (follow the camera) */
  const skyGroup = new T.Group(); skyGroup.userData.dyn=true; scene.add(skyGroup);
  const skyMat = new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, fog:false,
    uniforms:{uT:{value:0}, uTop:{value:new T.Color().setRGB(0.0015,0.0028,0.009)}, uHor:{value:FOG.clone()}, uGlow:{value:new T.Color().setRGB(0.10,0.045,0.014)}, uMoon:{value:moonDir}},
    vertexShader:"varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader:`uniform vec3 uTop,uHor,uGlow,uMoon; uniform float uT; varying vec3 vP;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec3 d=normalize(vP); float h=d.y;
        vec3 c=mix(uHor,uTop,smoothstep(-0.02,0.42,h));
        float city=pow(max(d.x,0.0),2.0)*exp(-max(h,0.0)*8.0); c+=uGlow*city;
        float halo=pow(max(dot(d,uMoon),0.0),40.0); c+=vec3(0.05,0.06,0.09)*halo;
        if(h>0.0){ vec2 p=d.xz/(h+0.16)*1.5+uT*vec2(0.006,0.003);
          float n=noise(p)*0.5+noise(p*2.1+3.0)*0.26+noise(p*4.3+9.0)*0.15+noise(p*8.9)*0.09;
          float cl=smoothstep(0.40,0.72,n)*smoothstep(0.0,0.10,h);
          vec3 lit=mix(vec3(0.020,0.021,0.031),vec3(0.070,0.043,0.028),exp(-h*3.0)*(0.55+0.45*d.x))*(0.55+0.8*n)+vec3(0.10,0.11,0.15)*pow(max(dot(d,uMoon),0.0),14.0);
          c=mix(c,lit,cl*0.9); }
        if(h<0.0) c=uHor;
        gl_FragColor=vec4(c,1.0); }`
  });
  const sky = new T.Mesh(new T.SphereGeometry(1500,48,24), skyMat); sky.renderOrder=-10; skyGroup.add(sky);
  {
    const n=420, pos=new Float32Array(n*3), col=new Float32Array(n*3);
    for(let i=0;i<n;i++){ const u=Math.random()*Math.PI*2, v=Math.acos(1-Math.random()*0.92); const r=1400;
      pos[i*3]=r*Math.sin(v)*Math.cos(u); pos[i*3+1]=r*Math.cos(v)+40; pos[i*3+2]=r*Math.sin(v)*Math.sin(u);
      const b=0.08+Math.pow(Math.random(),4)*0.5; col[i*3]=b*0.9; col[i*3+1]=b*0.95; col[i*3+2]=b; }
    const g=new T.BufferGeometry(); g.setAttribute("position",new T.BufferAttribute(pos,3)); g.setAttribute("color",new T.BufferAttribute(col,3));
    skyGroup.add(new T.Points(g, new T.PointsMaterial({size:1.5, sizeAttenuation:false, vertexColors:true, fog:false, depthWrite:false, transparent:true})));
  }
  const radialTex = (stops, size=256) => { const c=document.createElement("canvas"); c.width=c.height=size; const g=c.getContext("2d"); const gr=g.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2); stops.forEach(s=>gr.addColorStop(s[0],s[1])); g.fillStyle=gr; g.fillRect(0,0,size,size); const t=new T.CanvasTexture(c); return t; };
  {
    const mt = radialTex([[0,"rgba(255,255,255,1)"],[0.09,"rgba(255,255,255,1)"],[0.11,"rgba(220,230,255,.35)"],[0.3,"rgba(160,180,255,.08)"],[1,"rgba(0,0,0,0)"]]);
    const moon = new T.Sprite(new T.SpriteMaterial({map:mt, color:new T.Color().setRGB(1.5,1.55,1.7), fog:false, depthWrite:false, transparent:true}));
    moon.position.copy(moonDir).multiplyScalar(1300); moon.scale.setScalar(190); skyGroup.add(moon);
  }

  /* Mountains of Mount Lebanon with village lights (follow camera) */
  const farGroup = new T.Group(); farGroup.userData.dyn=true; scene.add(farGroup);
  const ridgeH = (t,s) => 60 + s*(Math.sin(t*0.0042+s)*0.5 + Math.sin(t*0.0113+1.3*s)*0.28 + Math.sin(t*0.029+2.1)*0.14 + Math.sin(t*0.071+s)*0.06)*110;
  const ridge = (x, s, color, order) => {
    const seg=260, pos=[], idx=[];
    for(let i=0;i<=seg;i++){ const z=-2200+i*(4400/seg); const h=ridgeH(z,s); pos.push(x,-40,z, x,h,z); if(i<seg){ const a=i*2; idx.push(a,a+2,a+1, a+1,a+2,a+3); } }
    const g=new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(pos,3)); g.setIndex(idx);
    const m=new T.Mesh(g,new T.MeshBasicMaterial({color, fog:false, side:T.DoubleSide})); m.renderOrder=order; farGroup.add(m);
  };
  ridge(820, 1.7, Lc("#121b35"), -8);
  ridge(560, 1.0, Lc("#0b1123"), -7);
  {
    const n=900, pos=new Float32Array(n*3);
    for(let i=0;i<n;i++){ const z=-1800+Math.random()*3600; const top=ridgeH(z,1.0); const y=-30+Math.pow(Math.random(),1.6)*(top+20)*0.92; pos[i*3]=556; pos[i*3+1]=y; pos[i*3+2]=z; }
    const g=new T.BufferGeometry(); g.setAttribute("position",new T.BufferAttribute(pos,3));
    const p=new T.Points(g,new T.PointsMaterial({size:2, sizeAttenuation:false, color:new T.Color().setRGB(1.5,0.7,0.25), fog:false, depthWrite:false, transparent:true})); p.renderOrder=-6; farGroup.add(p);
  }

  /* Road path: everything is authored in straight "road space" (x = across, z = -distance)
     and bent onto the course below; curvature is integrated into yaw and position lookup tables. */
  const S0=-700, S1=Math.ceil(END)+1600, SN_=S1-S0;
  /* The course itself (sections, U-turns, highway) is laid out from the CV data in course.js */
  const pathX=new Float32Array(SN_+1), pathZ=new Float32Array(SN_+1), pathH=new Float32Array(SN_+1), pathK=new Float32Array(SN_+1);
  {
    const raw=new Float32Array(SN_+1); let s=0;
    COURSE.forEach(([type,a,R])=>{ if(type==="S"){ s+=a; return; } const len=Math.abs(a)*Math.PI/180*R;
      for(let i=Math.ceil(s); i<s+len && i<=S1; i++) raw[i-S0]=Math.sign(a)/R; s+=len; });
    // soften each corner's entry and exit so the steering eases in (box blur keeps the total angle)
    const B=14; for(let i=0;i<=SN_;i++){ let acc=0; for(let k=-B;k<=B;k++){ const j=i+k; if(j>=0&&j<=SN_) acc+=raw[j]; } pathK[i]=acc/(2*B+1); }
    // integrate outward from s=0 so the start of the drive stays at the origin, heading -z
    const i0=-S0;
    for(let i=i0+1;i<=SN_;i++){ pathH[i]=pathH[i-1]+pathK[i-1]; const h=(pathH[i]+pathH[i-1])/2; pathX[i]=pathX[i-1]+Math.sin(h); pathZ[i]=pathZ[i-1]-Math.cos(h); }
    for(let i=i0-1;i>=0;i--){ pathH[i]=pathH[i+1]-pathK[i]; const h=(pathH[i]+pathH[i+1])/2; pathX[i]=pathX[i+1]-Math.sin(h); pathZ[i]=pathZ[i+1]+Math.cos(h); }
  }
  const sample=(arr,s)=>{ const f=Math.min(SN_-1e-4,Math.max(0,s-S0)), i=f|0, t=f-i; return arr[i]+(arr[i+1]-arr[i])*t; };
  /** Yaw of the road at distance s (radians, positive turns right toward +x). */
  const yawAt = s => sample(pathH,s);
  /** Curvature (dYaw/ds) at distance s. */
  const curveAt = s => sample(pathK,s);
  /** True when a road-space point would land on, or too near, another stretch of road
      (e.g. folded through the inside of a hairpin). margin = how much clear space it needs. */
  const crowded = (x,z,margin) => {
    const s=-z, px=sample(pathX,s)+Math.cos(yawAt(s))*x, pz=sample(pathZ,s)+Math.sin(yawAt(s))*x;
    const skip=Math.abs(x)*1.6+12, need=Math.abs(x)+margin;
    for(let q=-260;q<=S1-200;q+=3){ if(Math.abs(q-s)<skip) continue;
      const dx=pathX[q-S0]-px, dz=pathZ[q-S0]-pz; if(dx*dx+dz*dz<need*need) return true; }
    return false;
  };
  /** Map a road-space point (x across, y up, z = -distance) into world space. */
  const bend = (x,y,z,out=new T.Vector3()) => { const s=-z, h=sample(pathH,s); return out.set(sample(pathX,s)+Math.cos(h)*x, y, sample(pathZ,s)+Math.sin(h)*x); };
  /** Bend every vertex (and normal) of a geometry authored in road space. */
  const bendGeo = g => {
    const p=g.attributes.position, n=g.attributes.normal, v=new T.Vector3();
    for(let i=0;i<p.count;i++){
      const s=-p.getZ(i), h=yawAt(s);
      bend(p.getX(i),p.getY(i),p.getZ(i),v); p.setXYZ(i,v.x,v.y,v.z);
      if(n){ const nx=n.getX(i), nz=n.getZ(i), c=Math.cos(h), sn=Math.sin(h); n.setXYZ(i, nx*c-nz*sn, n.getY(i), nx*sn+nz*c); }
    }
    p.needsUpdate=true; if(n) n.needsUpdate=true; g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  };
  /** Place an Object3D (used to build instance matrices) at a road-space point, turned with the road. */
  const placeOnRoad = (o,x,y,z,extraYaw=0) => { bend(x,y,z,o.position); o.rotation.y=extraYaw-yawAt(-z); return o; };
  /* The U-turns each get their own set piece, built around the centre of the hairpin */
  const UT=TURNS;
  const turnFor=key=>TURNS.find(t=>SECTIONS[t.section].scene===key);
  // every bend gets its set piece; scenes repeat when there are more bends than scenes (see sceneFor in server/rules.js)
  const turnsFor=key=>TURNS.filter(t=>SECTIONS[t.section].scene===key);
  const turnCentre=t=>bend(t.side*t.R,0,-t.s0);
  const CLEARING_R={grid:47, neon:47};
  const CLEARINGS=UT.map(t=>({c:turnCentre(t), r:CLEARING_R[SECTIONS[t.section].scene]||20}));
  // room for the section billboard that stands beside each U-turn entrance
  const BOARD_X=22, BOARD_LEAD=20;
  TURNS.forEach(t=>CLEARINGS.push({c:bend(t.side*(BOARD_X+3),0,-(t.s0-BOARD_LEAD)), r:15}));
  const inClearing=(x,z)=>{ const p=bend(x,0,z); return CLEARINGS.some(k=>p.distanceTo(k.c)<k.r); };

  /* Cross roads (laid out in course.js): straight streets and bridges between neighbouring legs.
     Each one needs a gap in the kerbs, walls, rails, lamps and palms on the side where it joins. */
  // brightness on the ground under a lamp: inverse-square with the angle, eased to nothing at the rim
  const poolTex=radialTex(Array.from({length:17},(_,i)=>{ const d=i/16, v=Math.pow(1+d*d*5,-1.9)*Math.pow(1-d*d,1.5); return [d,`rgba(255,255,255,${v.toFixed(4)})`]; }));
  const LINK_W=12;
  const LINKS=CROSSINGS.map(c=>{ const a=bend(0,0,-c.sA), b=bend(0,0,-c.sB), dir=b.clone().sub(a);
    const len=dir.length(); dir.normalize(); return {...c, a, b, len, dir, perp:new T.Vector3(-dir.z,0,dir.x)}; });
  const GAPS=[]; LINKS.forEach(l=>{ GAPS.push({s:l.sA, side:l.side}); GAPS.push({s:l.sB, side:l.side}); });
  /** Is road distance s on the given side inside a junction gap? */
  const inGap=(s,side,half=LINK_W/2+1.5)=>GAPS.some(g=>g.side===side&&Math.abs(g.s-s)<half);
  const segDist=(px,pz,a,b)=>{ const dx=b.x-a.x, dz=b.z-a.z, t=Math.max(0,Math.min(1,((px-a.x)*dx+(pz-a.z)*dz)/(dx*dx+dz*dz))); return Math.hypot(px-a.x-dx*t, pz-a.z-dz*t); };
  /** Is a world point within margin of a cross road's carriageway? */
  const nearLink=(p,margin)=>LINKS.some(l=>segDist(p.x,p.z,l.a,l.b)<LINK_W/2+margin);

  /* Where the car may drive: a coarse occupancy map of every carriageway (main road, streets, bridges).
     Anything else (buildings, kerbs, the sea) blocks the car. */
  const DRIVE_RES=0.5, LAT_DRIVE=5.9;
  const drive=(()=>{
    let x0=1e9,z0=1e9,x1=-1e9,z1=-1e9;
    for(let s=ROAD_S0;s<=ROAD_S1;s+=4){ const x=sample(pathX,s), z=sample(pathZ,s); x0=Math.min(x0,x); x1=Math.max(x1,x); z0=Math.min(z0,z); z1=Math.max(z1,z); }
    x0-=20; z0-=20; x1+=20; z1+=20;
    const W=Math.ceil((x1-x0)/DRIVE_RES), H=Math.ceil((z1-z0)/DRIVE_RES), cells=new Uint8Array(W*H);
    const mark=(x,z)=>{ const i=((x-x0)/DRIVE_RES)|0, j=((z-z0)/DRIVE_RES)|0; if(i>=0&&j>=0&&i<W&&j<H) cells[j*W+i]=1; };
    for(let s=ROAD_S0+4;s<=ROAD_S1-4;s+=0.3){ const h=yawAt(s), cx=sample(pathX,s), cz=sample(pathZ,s), c=Math.cos(h), sn=Math.sin(h);
      for(let l=-LAT_DRIVE;l<=LAT_DRIVE;l+=0.3) mark(cx+c*l, cz+sn*l); }
    LINKS.forEach(l=>{ for(let t=0;t<=l.len;t+=0.3) for(let w=-(LINK_W/2-1.1); w<=LINK_W/2-1.1; w+=0.3) mark(l.a.x+l.dir.x*t+l.perp.x*w, l.a.z+l.dir.z*t+l.perp.z*w); });
    return {x0,z0,W,H,cells, ok:(x,z)=>{ const i=((x-x0)/DRIVE_RES)|0, j=((z-z0)/DRIVE_RES)|0; return i>=0&&j>=0&&i<W&&j<H&&cells[j*W+i]===1; }};
  })();
  /** Does a car centred at (x,z) and facing th fit on a carriageway (centre, nose and tail)? */
  const fits=(x,z,th)=>{ const fx=Math.sin(th)*2.1, fz=-Math.cos(th)*2.1; return drive.ok(x,z)&&drive.ok(x+fx,z+fz)&&drive.ok(x-fx,z-fz); };
  /** Nearest point on the main road to a world point: road distance s and signed lateral offset. */
  const project=(x,z,out)=>{
    let best=1e18, bs=0;
    for(let s=ROAD_S0;s<=ROAD_S1;s+=4){ const dx=sample(pathX,s)-x, dz=sample(pathZ,s)-z, d=dx*dx+dz*dz; if(d<best){ best=d; bs=s; } }
    out.s=bs;
    for(let s=bs-4;s<=bs+4;s+=0.25){ const dx=sample(pathX,s)-x, dz=sample(pathZ,s)-z, d=dx*dx+dz*dz; if(d<best){ best=d; out.s=s; } }
    const h=yawAt(out.s); out.lat=(x-sample(pathX,out.s))*Math.cos(h)+(z-sample(pathZ,out.s))*Math.sin(h); return out;
  };

  /* Sea with moon path */
  const seaMat = new T.ShaderMaterial({
    uniforms:Object.assign({uTime:{value:0}, uMoon:{value:moonDir}, uFog:{value:FOG}, uFogD:{value:FOG_D}},wet.uniforms),
    vertexShader:"varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader:`uniform float uTime,uFogD,uReflOn; uniform sampler2D uRefl; uniform mat4 uReflM; uniform vec3 uMoon,uFog; varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec2 p=vW.xz*0.12;
        float n=noise(p+vec2(uTime*0.05,uTime*0.08))*0.6+noise(p*2.7-vec2(uTime*0.12,0.0))*0.3+noise(p*7.0+uTime*0.25)*0.1;
        vec3 col=vec3(0.004,0.011,0.022)+vec3(0.006,0.012,0.022)*n;
        vec3 V=normalize(cameraPosition-vW);
        vec2 toF=normalize(vW.xz-cameraPosition.xz); vec2 md=normalize(uMoon.xz);
        float al=max(dot(toF,md),0.0);
        float sp=smoothstep(0.6,0.96,noise(vW.xz*vec2(1.4,0.55)+uTime*vec2(0.35,0.9)));
        col+=vec3(0.78,0.85,1.0)*(pow(al,260.0)*sp*4.0+pow(al,26.0)*0.035);
        float fr=pow(1.0-max(V.y,0.0),5.0); col+=vec3(0.03,0.045,0.09)*fr;
        if(uReflOn>0.5){ vec3 g=mix(vW,cameraPosition,-vW.y/(cameraPosition.y-vW.y)); vec4 rc=uReflM*vec4(g,1.0);   // where this ray meets the mirror plane
          float near=min(1.0,40.0/length(vW-cameraPosition)); vec2 w=vec2(noise(p*9.0+uTime*0.7),noise(p*9.0+40.0-uTime*0.6))-0.5; vec2 uv=rc.xy/rc.w+w*vec2(0.02,0.09)*(0.35+0.65*near); vec3 r=vec3(0.0);
          for(int i=-2;i<=2;i++) r+=min(texture2D(uRefl,uv+vec2(0.0,float(i)*0.022),1.6).rgb,vec3(6.0)); col+=r*0.2*(0.10+0.90*pow(1.0-max(V.y,0.0),3.0)); }
        float d=length(vW-cameraPosition); float f=1.0-exp(-d*d*uFogD*uFogD); col=mix(col,uFog,clamp(f,0.0,1.0));
        gl_FragColor=vec4(col,1.0); }`
  });
  const sea = new T.Mesh(new T.PlaneGeometry(4000,4000), seaMat);
  sea.rotation.x=-Math.PI/2; sea.position.set(0,-1.4,0); sea.userData.dyn=true; hideFromMirror(sea); scene.add(sea);

  /* Road */
  const ROAD_L = END + 900, ROAD_Z = -END/2 - 250;
  const asphalt = () => {
    const c=document.createElement("canvas"); c.width=512; c.height=1024; const g=c.getContext("2d");
    g.fillStyle="#25262b"; g.fillRect(0,0,512,1024);
    const im=g.getImageData(0,0,512,1024), d=im.data;
    for(let i=0;i<d.length;i+=4){ const n=(Math.random()*24-12)|0; d[i]+=n; d[i+1]+=n; d[i+2]+=n+1; }
    g.putImageData(im,0,0);
    for(let i=0;i<46;i++){ g.fillStyle=`rgba(0,0,0,${Math.random()*0.22})`; g.beginPath(); g.ellipse(Math.random()*512,Math.random()*1024,20+Math.random()*90,50+Math.random()*180,0,0,7); g.fill(); }
    const px=m=>256+m*36.57;
    g.fillStyle="#cfccc4";
    g.fillRect(px(-6.6)-4,0,7,1024); g.fillRect(px(6.6)-3,0,7,1024);
    g.fillStyle="#e2c46a"; g.fillRect(px(-0.18)-3,0,5,1024); g.fillRect(px(0.18)-2,0,5,1024);
    g.fillStyle="#cfccc4";
    for(const m of [-3.4,3.4]) for(let y=0;y<1024;y+=1024/3) g.fillRect(px(m)-3,y+20,6,1024/3*0.38);
    const t=new T.CanvasTexture(c); t.encoding=T.sRGBEncoding; t.wrapS=T.ClampToEdgeWrapping; t.wrapT=T.RepeatWrapping; t.anisotropy=maxAniso; t.repeat.set(1,ROAD_L/28); return t;
  };
  const rough = () => {
    const c=document.createElement("canvas"); c.width=256; c.height=512; const g=c.getContext("2d");
    g.fillStyle="#8c8c8c"; g.fillRect(0,0,256,512);
    g.filter="blur(10px)";
    for(let i=0;i<34;i++){ const v=30+Math.random()*60|0; g.fillStyle=`rgb(${v},${v},${v})`; g.beginPath(); g.ellipse(Math.random()*256,Math.random()*512,12+Math.random()*50,30+Math.random()*90,0,0,7); g.fill(); }
    const t=new T.CanvasTexture(c); t.wrapT=T.RepeatWrapping; t.anisotropy=maxAniso; t.repeat.set(1,ROAD_L/28); return t;
  };
  const roadMat = wet.wetten(new T.MeshStandardMaterial({map:asphalt(), roughnessMap:rough(), roughness:0.62, metalness:0, envMapIntensity:wet.on?0.35:0.85}), {gloss:0.95});   // wet asphalt
  const SEGS=Math.ceil(ROAD_L/3);
  const onRoad = (geo,x,y) => bendGeo(geo.translate(x,y,ROAD_Z));
  scene.add(hideFromMirror(new T.Mesh(onRoad(new T.PlaneGeometry(14, ROAD_L, 1, SEGS).rotateX(-Math.PI/2),0,0), roadMat)));

  const concrete = new T.MeshStandardMaterial({color:Lc("#3a3c44"), roughness:0.85, metalness:0, envMapIntensity:0.3});
  const paving = wet.wetten(new T.MeshStandardMaterial({color:Lc("#5b5a58"), roughness:0.8, metalness:0, envMapIntensity:0.3}), {gloss:0.5, puddles:0.6, tiles:0.6});
  const curbM = new T.MeshStandardMaterial({color:Lc("#6f717a"), roughness:0.7, envMapIntensity:0.3});
  const metal = new T.MeshStandardMaterial({color:Lc("#9aa0ab"), roughness:0.35, metalness:0.9, envMapIntensity:0.8});
  const darkMetal = new T.MeshStandardMaterial({color:Lc("#1b1d23"), roughness:0.45, metalness:0.7, envMapIntensity:0.6});
  // kerbs, walls and rails run the length of the road in pieces, leaving gaps where cross roads join
  const box = (w,h,m,x,y) => {
    const side=Math.sign(x), cuts=GAPS.filter(g=>g.side===side).map(g=>[g.s-LINK_W/2-0.8, g.s+LINK_W/2+0.8]).sort((p,q)=>p[0]-q[0]);
    let from=ROAD_S0; const pieces=[];
    cuts.forEach(([a,b])=>{ if(a>from) pieces.push([from,a]); from=Math.max(from,b); }); pieces.push([from,ROAD_S1]);
    pieces.forEach(([a,b])=>{ const L=b-a; if(L<0.5) return;
      const o=new T.Mesh(bendGeo(new T.BoxGeometry(w,h,L,1,1,Math.max(1,Math.ceil(L/3))).translate(x,y,-(a+b)/2)),m); if(m===paving||y<0) hideFromMirror(o); scene.add(o); });
  };
  box(4.4,0.18,paving, 9.2,0.09);
  box(6,0.18,paving,-10,0.09);
  box(0.25,0.22,curbM, 7.1,0.11);
  box(0.25,0.22,curbM,-7.1,0.11);
  box(0.5,1.6,concrete,-13.2,-0.7);
  box(0.06,0.06,metal,-12.9,1.05);
  box(0.04,0.04,metal,-12.9,0.6);
  /* City-side ground, so the sea stays on the corniche side through the bends */
  const groundM=wet.wetten(new T.MeshStandardMaterial({color:Lc("#26272b"), roughness:0.95, envMapIntensity:0.2}), {gloss:0.7});
  scene.add(hideFromMirror(new T.Mesh(onRoad(new T.PlaneGeometry(100, ROAD_L+300, 1, SEGS).rotateX(-Math.PI/2),61.4,-0.05),groundM)));
  {
    const n=Math.floor(ROAD_L/2.5), im=new T.InstancedMesh(new T.BoxGeometry(0.06,1.05,0.06), metal, n), d=new T.Object3D();
    for(let i=0;i<n;i++){ const z=ROAD_Z+ROAD_L/2-i*2.5; placeOnRoad(d,-12.9,0.6,z); d.scale.setScalar(inGap(-z,-1)?0:1); d.updateMatrix(); im.setMatrixAt(i,d.matrix); }
    scene.add(im);
  }

  /* Cross streets through the city and bridges over the sea channels */
  {
    const base=asphalt(), lampHead=new T.MeshBasicMaterial({color:new T.Color().setRGB(9,4.6,1.5)});
    const poolM=new T.MeshBasicMaterial({map:poolTex, color:new T.Color().setRGB(0.3,0.15,0.05), transparent:true, blending:T.AdditiveBlending, depthWrite:false});
    const poleG=new T.CylinderGeometry(0.07,0.12,7.4,8).translate(0,3.7,0), headG=new T.BoxGeometry(0.8,0.12,0.32), poolG=new T.PlaneGeometry(12,12).rotateX(-Math.PI/2);
    LINKS.forEach(l=>{
      const g=new T.Group(); g.position.copy(l.a).lerp(l.b,0.5); g.rotation.y=Math.atan2(l.dir.x,l.dir.z); scene.add(g);
      const tex=base.clone(); tex.needsUpdate=true; tex.repeat.set(1,l.len/28);
      const road=new T.Mesh(new T.PlaneGeometry(LINK_W,l.len).rotateX(-Math.PI/2), wet.wetten(new T.MeshStandardMaterial({map:tex, roughness:0.8, envMapIntensity:0.4}),{gloss:0.95}));
      road.position.y=-0.012; hideFromMirror(road); g.add(road);
      const span=l.len-2*13.6;   // between the two main roads' outer edges
      if(l.kind==="bridge"){
        const deck=new T.Mesh(new T.BoxGeometry(LINK_W+1.2,0.8,span),concrete); deck.position.y=-0.43; hideFromMirror(deck); g.add(deck);
        [-1,1].forEach(sd=>{
          const wall=new T.Mesh(new T.BoxGeometry(0.35,0.9,span),concrete); wall.position.set(sd*(LINK_W/2+0.35),0.42,0); g.add(wall);
          const rail=new T.Mesh(new T.BoxGeometry(0.07,0.07,span),metal); rail.position.set(sd*(LINK_W/2+0.35),1.15,0); g.add(rail);
        });
        for(let z=-span/2+6; z<span/2-4; z+=18){ [-1,1].forEach(sd=>{ const p=new T.Mesh(new T.CylinderGeometry(0.7,0.9,7,10),concrete); p.position.set(sd*(LINK_W/2-1),-4.3,z); hideFromMirror(p); g.add(p); }); }
      } else {
        [-1,1].forEach(sd=>{ const kerb=new T.Mesh(new T.BoxGeometry(0.25,0.22,span),curbM); kerb.position.set(sd*(LINK_W/2+0.1),0.11,0); g.add(kerb);
          const walk=new T.Mesh(new T.BoxGeometry(3,0.16,span),paving); walk.position.set(sd*(LINK_W/2+1.7),0.08,0); hideFromMirror(walk); g.add(walk); });
      }
      // street lights along the link, alternating sides
      let k=0;
      for(let z=-span/2+8; z<span/2-6; z+=24, k++){ const sd=k%2?1:-1, x=sd*(LINK_W/2+0.9);
        const pole=new T.Mesh(poleG,darkMetal); pole.position.set(x,0,z); g.add(pole);
        const head=new T.Mesh(headG,lampHead); head.position.set(x-sd*1.1,7.3,z); g.add(head);
        const pool=new T.Mesh(poolG,poolM); pool.position.set(x-sd*3.2,0.03,z); hideFromMirror(pool); g.add(pool); }
    });
  }

  /* Street lights: sodium heads, light pools, recycled dynamic lights */
  const LAMP_GAP=34, lamps=[];
  // lamp arms reach over the road at the billboards' height, so lamps beside a billboard are left out
  const atBoard=s=>STOPS.some(b=>Math.abs(s-b-BB_AHEAD)<7);
  for(let z=60; z>-(END+690); z-=LAMP_GAP){ lamps.push([1,z,inGap(-z,1,LINK_W/2+2)||atBoard(-z)]); lamps.push([-1,z-LAMP_GAP/2,inGap(LAMP_GAP/2-z,-1,LINK_W/2+2)||atBoard(LAMP_GAP/2-z)]); }
  {
    const n=lamps.length, d=new T.Object3D();
    const poles=new T.InstancedMesh(new T.CylinderGeometry(0.08,0.14,8.6,8).translate(0,4.3,0), darkMetal, n);
    const arms=new T.InstancedMesh(new T.BoxGeometry(3.4,0.1,0.12), darkMetal, n);
    const headMat=new T.MeshBasicMaterial({color:new T.Color().setRGB(9,4.6,1.5)});
    const heads=new T.InstancedMesh(new T.BoxGeometry(0.95,0.12,0.36), headMat, n);
    const poolMat=new T.MeshBasicMaterial({map:poolTex, color:new T.Color().setRGB(0.34,0.17,0.05), transparent:true, blending:T.AdditiveBlending, depthWrite:false});
    const pools=new T.InstancedMesh(new T.PlaneGeometry(15,15).rotateX(-Math.PI/2), poolMat, n);
    lamps.forEach(([s,z,gone],i)=>{
      d.scale.setScalar(gone?0:1);   // lamps standing in a junction are left out
      placeOnRoad(d,s*8.6,0,z); d.updateMatrix(); poles.setMatrixAt(i,d.matrix);
      placeOnRoad(d,s*(8.6-1.7),8.5,z); d.updateMatrix(); arms.setMatrixAt(i,d.matrix);
      placeOnRoad(d,s*5.2,8.4,z); d.updateMatrix(); heads.setMatrixAt(i,d.matrix);
      placeOnRoad(d,s*5.0,0.035,z); d.updateMatrix(); pools.setMatrixAt(i,d.matrix);
    });
    hideFromMirror(pools); scene.add(poles,arms,heads,pools);
  }
  const dyn=[]; for(let i=0;i<(LOW?0:2);i++){ const p=new T.PointLight(Lc("#ffae5a"), 4.2, 26, 2); scene.add(p); dyn.push(p); }

  /* Palms along the corniche */
  {
    const trunkG=new T.CylinderGeometry(0.11,0.2,7,7).translate(0,3.5,0);
    const fr=[];
    const PF=LOW?16:26;
    for(let k=0;k<PF;k++){
      const g=new T.PlaneGeometry(1.5,3.5,2,8), p=g.attributes.position, ring=k%3, lift=[1.7,0.9,0.1][ring], sag=[2.3,2.6,2.5][ring], reachF=[0.85,1,0.92][ring];
      for(let i=0;i<p.count;i++){ const w=p.getX(i), t=(p.getY(i)+1.75)/3.5; p.setXYZ(i, t*3.3*reachF, t*lift-t*t*sag-Math.abs(w)*0.45*t, w*(0.55+0.45*Math.sin(Math.PI*Math.min(1,t*0.9+0.08)))); }
      g.rotateY(k*2.399+Math.random()*0.2); fr.push(g);
    }
    // one leaf, drawn once: a rib with narrow leaflets sweeping toward the tip
    const leafTex=(()=>{ const c=document.createElement("canvas"); c.width=128; c.height=256; const g=c.getContext("2d"); g.strokeStyle="#fff"; g.lineCap="round";
      g.lineWidth=5; g.beginPath(); g.moveTo(64,256); g.lineTo(64,4); g.stroke();
      for(let y=246;y>14;y-=6.5){ const l=60*Math.min(1,(y+20)/90); [-1,1].forEach(s=>{ g.lineWidth=3; g.beginPath(); g.moveTo(64,y); g.lineTo(64+s*l,y-20); g.stroke(); }); }
      const t=new T.CanvasTexture(c); t.anisotropy=maxAniso; return t; })();
    const frondG=T.BufferGeometryUtils.mergeBufferGeometries(fr); frondG.computeVertexNormals();
    // no palms in junctions, under the billboards, or in front of section boards on the sea side
    const blocksBoard=s=>STOPS.some(b=>Math.abs(s-b-BB_AHEAD)<10)||TURNS.some(t=>t.side<0&&Math.abs(s-t.s0+BOARD_LEAD)<14);
    const zs=[]; for(let z=40; z>-(END+690); z-=15) if(!inGap(-z,-1,LINK_W/2+3)&&!blocksBoard(-z)) zs.push(z);
    const trunks=new T.InstancedMesh(trunkG,new T.MeshStandardMaterial({color:Lc("#2d241b"),roughness:0.95}),zs.length);
    const fronds=new T.InstancedMesh(frondG,new T.MeshStandardMaterial({color:Lc("#2c4426"),roughness:0.85,envMapIntensity:0.35,side:T.DoubleSide,alphaMap:leafTex,alphaTest:0.5}),zs.length);
    const d=new T.Object3D(), top=new T.Vector3();
    zs.forEach((z,i)=>{ placeOnRoad(d,-10.6+Math.random()*0.6,0.18,z+Math.random()*3); d.rotation.x=(Math.random()-0.5)*0.12; d.rotation.z=(Math.random()-0.3)*0.16; d.scale.setScalar(0.85+Math.random()*0.35); d.updateMatrix(); trunks.setMatrixAt(i,d.matrix);
      top.set(0,7,0).applyMatrix4(d.matrix); d.position.copy(top); d.rotation.set(0,Math.random()*6.28,0); d.updateMatrix(); fronds.setMatrixAt(i,d.matrix); });
    scene.add(trunks,fronds);
  }

  /* Beirut: a continuous street wall of shops and flats along the road, taller blocks behind (see city.js) */
  {
    const items=[], rnd=(a,b)=>a+Math.random()*(b-a), free=(bx,z,r)=>!crowded(bx,z,17)&&!inClearing(bx,z)&&!nearLink(bend(bx,0,z),r);
    const add=(bx,z,w,h,d,style,shops,detail)=>{ const p=bend(bx,0,z); items.push({x:p.x, z:p.z, yaw:-yawAt(-z), w, h, d, style, shops, detail}); };
    for(let z=120; z>-(END+690);){ const d=rnd(11,18), w=rnd(10,14), bx=17.2+Math.random()*1.4+w/2;
      if(Math.random()>0.06&&free(bx,z-d/2,9)) add(bx,z-d/2,w,rnd(11,31),d,Math.random()<0.7?STYLE.home:STYLE.office,true,true); z-=d+(Math.random()<0.75?0.25:rnd(2,5)); }
    for(let row=1; row<(small?4:6); row++) for(let z=120; z>-(END+690);){ const w=rnd(9,16), d=rnd(10,18), bx=25+row*19+Math.random()*5;
      if(Math.random()>0.12&&free(bx,z-d/2,11)){ const h=16+Math.random()*(22+row*12); add(bx,z-d/2,w,h,d,h>44&&Math.random()<0.6?STYLE.glass:Math.random()<0.55?STYLE.home:STYLE.office,false,row===1); } z-=d+rnd(1.5,6); }
    /* Downtown: a ring of shops and small hotels round the inside of the bend, a clock-tower square behind */
    turnsFor("neon").forEach(t=>{ const c=turnCentre(t), y0=yawAt(t.s0), rr=t.R-22, n=Math.max(5,Math.floor(rr*2.5/14)), d=rr*2.5/n-0.4;
      for(let k=0;k<n;k++){ const a=0.32+(k+0.5)/n*2.5, ox=Math.cos(a), oz=-Math.sin(a), wx=ox*Math.cos(y0)-oz*Math.sin(y0), wz=ox*Math.sin(y0)+oz*Math.cos(y0);
        items.push({x:c.x+wx*rr, z:c.z+wz*rr, yaw:Math.atan2(wz,-wx), w:10, h:rnd(11,20), d, style:k%3===1?STYLE.office:STYLE.home, shops:true, detail:true, neon:true}); } });
    /* Business district: a tight cluster of glass towers over a paved plaza */
    turnsFor("grid").forEach(t=>{ const c=turnCentre(t), y0=yawAt(t.s0);
      [[0,-8,86,15],[-19,4,58,13],[18,6,70,13],[-16,-22,44,12],[17,-20,52,12],[1,22,38,15]].forEach(([x,z,h,w],k)=>{
        items.push({x:c.x+x*Math.cos(y0)-z*Math.sin(y0), z:c.z+x*Math.sin(y0)+z*Math.cos(y0), yaw:-y0, w, h, d:w+2, style:k===4?STYLE.office:STYLE.glass, shops:true, detail:false}); }); });
    city.build(items);
  }

  /* The car: procedural coupé */
  const car = new T.Group(); car.userData.dyn=true; scene.add(car);
  const body = new T.Group(); car.add(body);
  // clearcoat roughly doubles the shading cost, so the low tier gets plain standard paint and glass
  const Coat = LOW ? T.MeshStandardMaterial : T.MeshPhysicalMaterial, coat = o => { if(LOW){ delete o.clearcoat; delete o.clearcoatRoughness; } return new Coat(o); };
  const paint = coat({color:Lc("#c3c7cf"), metalness:0.82, roughness:LOW?0.22:0.27, clearcoat:1, clearcoatRoughness:0.03, envMapIntensity:1.6});
  const glass = coat({color:Lc("#050608"), metalness:0.9, roughness:0.04, clearcoat:1, envMapIntensity:1.8});
  const blackTrim = new T.MeshStandardMaterial({color:Lc("#0b0c0f"), roughness:0.5, metalness:0.3});
  const hlM=new T.MeshBasicMaterial({color:new T.Color(0,0,0)});
  const tlM=new T.MeshBasicMaterial({color:new T.Color().setRGB(9,0.35,0.25)});
  const revM=new T.MeshBasicMaterial({color:new T.Color().setRGB(0.04,0.04,0.045)});
  let spot, red, coneMat;
  {
    const s=new T.Shape();
    s.moveTo(2.30,0.30); s.lineTo(1.93,0.30);
    s.absarc(1.45,0.37,0.48,0,Math.PI,false);
    s.lineTo(0.97,0.30); s.lineTo(-0.97,0.30);
    s.absarc(-1.45,0.37,0.48,0,Math.PI,false);
    s.lineTo(-2.30,0.32); s.lineTo(-2.36,0.70);
    s.quadraticCurveTo(-2.37,0.93,-2.05,0.97);
    s.lineTo(-0.9,1.0); s.lineTo(0.9,0.98);
    s.quadraticCurveTo(1.65,0.93,2.12,0.77);
    s.quadraticCurveTo(2.40,0.66,2.37,0.46);
    s.lineTo(2.30,0.30);
    const g=new T.ExtrudeGeometry(s,{depth:1.68, bevelEnabled:true, bevelThickness:0.16, bevelSize:0.06, bevelSegments:8, curveSegments:28});
    g.translate(0,0,-0.84); body.add(new T.Mesh(g,paint));
    const c=new T.Shape();
    c.moveTo(-1.75,0.96); c.bezierCurveTo(-1.25,1.06,-0.95,1.31,-0.32,1.34);
    c.lineTo(0.18,1.33); c.quadraticCurveTo(0.72,1.26,1.18,0.96); c.lineTo(-1.75,0.96);
    const cg=new T.ExtrudeGeometry(c,{depth:1.22, bevelEnabled:true, bevelThickness:0.12, bevelSize:0.05, bevelSegments:6, curveSegments:24});
    cg.translate(0,0,-0.61); body.add(new T.Mesh(cg,glass));
    const sk=new T.Mesh(new T.BoxGeometry(1.9,0.1,2.02),blackTrim); sk.position.set(0,0.31,0); body.add(sk);
    const dif=new T.Mesh(new T.BoxGeometry(0.12,0.16,1.6),blackTrim); dif.position.set(-2.33,0.36,0); body.add(dif);
    const grille=new T.Mesh(new T.BoxGeometry(0.06,0.12,1.1),blackTrim); grille.position.set(2.36,0.42,0); body.add(grille);
    [-1,1].forEach(sd=>{ const hl=new T.Mesh(new T.BoxGeometry(0.08,0.045,0.46),hlM); hl.position.set(2.31,0.64,sd*0.62); hl.rotation.y=sd*0.18; body.add(hl);
      const mir=new T.Mesh(new T.BoxGeometry(0.22,0.1,0.14),paint); mir.position.set(0.95,1.04,sd*1.0); body.add(mir); });
    const tl=new T.Mesh(new T.BoxGeometry(0.05,0.05,1.78),tlM); tl.position.set(-2.37,0.80,0); body.add(tl);
    [-1,1].forEach(sd=>{ const rv=new T.Mesh(new T.BoxGeometry(0.04,0.07,0.22),revM); rv.position.set(-2.37,0.56,sd*0.58); body.add(rv); });
  }
  const wheels=[];
  {
    const tireM=new T.MeshStandardMaterial({color:Lc("#0d0d0f"), roughness:0.9});
    const rimM=new T.MeshStandardMaterial({color:Lc("#b9bec7"), roughness:0.22, metalness:1, envMapIntensity:1.4});
    const calM=new T.MeshStandardMaterial({color:Lc("#c8401d"), roughness:0.4});
    [[1.45,1],[1.45,-1],[-1.45,1],[-1.45,-1]].forEach(([x,sd])=>{
      const w=new T.Group(); w.position.set(x,0.37,sd*0.86);
      const inner=new T.Group(); inner.rotation.x=Math.PI/2; w.add(inner);
      inner.add(new T.Mesh(new T.CylinderGeometry(0.37,0.37,0.27,36),tireM));
      inner.add(new T.Mesh(new T.CylinderGeometry(0.26,0.26,0.28,36),rimM));
      for(let k=0;k<5;k++){ const sp=new T.Mesh(new T.BoxGeometry(0.06,0.3,0.42),rimM); sp.rotation.y=k*Math.PI*2/5; sp.position.y=0; inner.add(sp); }
      const cal=new T.Mesh(new T.BoxGeometry(0.16,0.12,0.06),calM); cal.position.set(0.1,0.12,sd*-0.05); w.add(cal);
      car.add(w); wheels.push(w);
    });
  }
  {
    const sh=new T.Mesh(new T.PlaneGeometry(5.8,2.8).rotateX(-Math.PI/2), new T.MeshBasicMaterial({map:radialTex([[0,"rgba(0,0,0,.85)"],[0.55,"rgba(0,0,0,.45)"],[1,"rgba(0,0,0,0)"]]), transparent:true, depthWrite:false}));
    sh.position.y=0.02; sh.name="procShadow"; car.add(sh);
    spot=new T.SpotLight(Lc("#eaf1ff"), 0, 70, 0.42, 0.55, 1.1); spot.position.set(2.2,0.66,0); if(!LOW) car.add(spot);   // low tier: the light cones carry the headlights
    const tgt=new T.Object3D(); tgt.position.set(26,-1.2,0); car.add(tgt); spot.target=tgt;
    // tail-light glow on the road: an additive decal rather than a real light
    red=new T.Mesh(new T.PlaneGeometry(3.4,3).rotateX(-Math.PI/2), new T.MeshBasicMaterial({map:radialTex([[0,"rgba(255,255,255,1)"],[0.25,"rgba(255,255,255,.55)"],[0.55,"rgba(255,255,255,.15)"],[1,"rgba(255,255,255,0)"]],128), color:new T.Color().setRGB(0.5,0.05,0.03), transparent:true, blending:T.AdditiveBlending, depthWrite:false}));
    red.position.set(-3.2,0.04,0); car.add(red);
    coneMat=new T.ShaderMaterial({transparent:true, depthWrite:false, blending:T.AdditiveBlending, side:T.DoubleSide, uniforms:{uI:{value:0}},
      vertexShader:"varying vec2 vUv; varying vec3 vN,vV; varying float vY; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vY=w.y; vec4 m=viewMatrix*w; vV=-m.xyz; vN=normalMatrix*normal; gl_Position=projectionMatrix*m; }",
      fragmentShader:"uniform float uI; varying vec2 vUv; varying vec3 vN,vV; varying float vY; void main(){ float edge=clamp(abs(dot(normalize(vN),normalize(vV))),0.0,1.0); float a=pow(clamp(vUv.y,0.0,1.0),3.5)*edge*edge*smoothstep(0.0,0.5,vY)*0.05*uI; gl_FragColor=vec4(vec3(0.85,0.90,1.0)*a,1.0); }"});
    [-1,1].forEach(sd=>{ const h=13, th=Math.PI/2-0.03; const cone=new T.Mesh(new T.ConeGeometry(1.7,h,32,1,true),coneMat); cone.rotation.z=th; cone.position.set(2.2+Math.sin(th)*h/2,0.64-Math.cos(th)*h/2,sd*0.68); hideFromMirror(cone); car.add(cone); });
    // what the lamps throw on the road: two overlapping lobes with a sharp near edge, fading out ahead
    const beam=new T.Mesh(new T.PlaneGeometry(34,15).rotateX(-Math.PI/2), new T.ShaderMaterial({transparent:true, depthWrite:false, blending:T.AdditiveBlending, uniforms:coneMat.uniforms,
      vertexShader:"varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader:`uniform float uI; varying vec2 vUv; float lobe(float x,float z){ float w=0.35+x*0.16; return exp(-z*z/(w*w)); } void main(){ float x=vUv.x*34.0, z=(vUv.y-0.5)*15.0; float l=lobe(x,z-0.68-x*0.012)+lobe(x,z+0.68+x*0.012); float f=smoothstep(0.3,3.5,x)*exp(-x*0.085)*smoothstep(34.0,24.0,x); gl_FragColor=vec4(vec3(0.80,0.86,1.0)*l*f*${LOW?"0.17":"0.10"}*uI,1.0); }`}));
    beam.position.set(2.3+17,0.045,0); hideFromMirror(beam); car.add(beam);
    hideFromMirror(red);
  }
  car.rotation.y=Math.PI/2;

  /* High-detail car: Ferrari 458 Italia by vicent091036 (CC BY 4.0, via the three.js examples).
     It takes over the coupé's lamp materials so ignition, brake and reverse effects still work;
     if it can't load, the procedural coupé above stays. */
  const BASE=import.meta.env.BASE_URL;
  let modelWheels=null;
  const carReady=new Promise(res=>{
    const timer=setTimeout(res,12000);
    const finish=()=>{ clearTimeout(timer); res(); };
    const draco=new DRACOLoader(); draco.setDecoderPath(BASE+"draco/");
    const loader=new GLTFLoader(); loader.setDRACOLoader(draco);
    loader.load(BASE+"models/ferrari-lite.glb", gltf=>{
      const m=gltf.scene.children[0];
      const detail=new T.MeshStandardMaterial({color:0xffffff, metalness:1, roughness:0.4, envMapIntensity:1.4});
      const glassM=coat({color:0x1b2029, metalness:0.2, roughness:0, clearcoat:1, transparent:true, opacity:0.38, envMapIntensity:2});
      const set=(name,mat)=>{ const o=m.getObjectByName(name); if(o) o.material=mat; };
      set("body",paint); set("glass",glassM); set("lights",hlM); set("leds",hlM); set("lights_red",tlM);
      ["rim_fl","rim_fr","rim_rr","rim_rl","trim"].forEach(n=>set(n,detail));
      // at night, from outside, the cabin reads as one dark material and the brightwork as one metal;
      // sharing them lets those parts merge into a few draw calls
      const cabin=new T.MeshStandardMaterial({color:Lc("#1a1416"), roughness:0.75, metalness:0.1});
      m.traverse(o=>{ if(!o.isMesh||!o.material||o.material===paint||o.material===glassM||o.material===hlM||o.material===tlM) return;
        const n=(o.material.name||"").toLowerCase();
        if(/leather|interior|carbon|carpet|plastic/.test(n)) o.material=cabin;
        else if(/metal|chrome/.test(n)) o.material=detail; });
      modelWheels=["wheel_fl","wheel_fr","wheel_rl","wheel_rr"].map(n=>m.getObjectByName(n)).filter(Boolean);
      // merge the model's parts by material: the body as one set, each wheel as its own (wheels still spin/steer)
      const mergeParts=(root,skip)=>{ root.updateMatrixWorld(true); const inv=new T.Matrix4().copy(root.matrixWorld).invert(), by=new Map();
        root.traverse(o=>{ if(!o.isMesh||Array.isArray(o.material)) return; for(let p=o; p&&p!==root; p=p.parent) if(skip.includes(p)) return;
          const k=o.material.uuid+"|"+Object.keys(o.geometry.attributes).sort().join(",")+"|"+(o.geometry.index?"i":"n"); if(!by.has(k)) by.set(k,[]); by.get(k).push(o); });
        by.forEach(list=>{ if(list.length<2) return;
          const geo=T.BufferGeometryUtils.mergeBufferGeometries(list.map(o=>o.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv,o.matrixWorld))),false);
          if(!geo) return; const mm=new T.Mesh(geo,list[0].material); root.add(mm); list.forEach(o=>o.parent.remove(o)); }); };
      mergeParts(m,modelWheels); modelWheels.forEach(w=>mergeParts(w,[]));
      modelWheels.forEach(w=>{ w.rotation.order="YXZ"; });
      m.rotation.y=-Math.PI/2;   // the model faces -z; the car group drives along +x
      const ao=new T.TextureLoader().load(BASE+"models/ferrari_ao.png");
      const shadow=new T.Mesh(new T.PlaneGeometry(0.655*4,1.3*4).rotateX(-Math.PI/2), new T.MeshBasicMaterial({map:ao, blending:T.MultiplyBlending, transparent:true, depthWrite:false}));
      shadow.position.y=0.01; shadow.renderOrder=2; m.add(shadow);
      body.children.forEach(o=>{ if(o.material===revM) o.position.x=-2.2; else o.visible=false; });
      wheels.forEach(w=>{ w.visible=false; });
      const ps=car.getObjectByName("procShadow"); if(ps) ps.visible=false;
      body.add(m);
      draco.dispose();
      finish();
    }, undefined, err=>{ console.warn("Car model failed to load; keeping the built-in coupé.", err); finish(); });
  });

  const dotTex = radialTex([[0,"rgba(255,255,255,1)"],[0.25,"rgba(255,255,255,.8)"],[1,"rgba(0,0,0,0)"]], 64);
  const additive = (color, extra) => Object.assign({color, transparent:true, blending:T.AdditiveBlending, depthWrite:false}, extra);

  /* Traffic: oncoming headlights and overtaking tail-lights, recycled around the camera */
  const TRAFFIC=[];
  [[-1.9,1,24,small?3:4]].forEach(([x,dir,sp,n])=>{
    for(let k=0;k<n;k++) TRAFFIC.push({x, dir, sp, z:-k*(620/n)-Math.random()*60});
  });
  const TN=TRAFFIC.length, TR_SPAN=620, TR_BACK=160;
  const carPaint=new T.MeshStandardMaterial({color:0xffffff, metalness:0.55, roughness:0.28, envMapIntensity:1.1, side:T.DoubleSide});
  const carGlass=new T.MeshStandardMaterial({color:Lc("#07090c"), metalness:0.6, roughness:0.06, envMapIntensity:1.5, side:T.DoubleSide});
  const carTrim=new T.MeshStandardMaterial({color:0xffffff, vertexColors:true, metalness:0.2, roughness:0.55});
  const carGeo=CAR_KINDS.map(carGeometry);
  TRAFFIC.forEach((c,q)=>{ c.kind=q%CAR_KINDS.length; c.slot=TRAFFIC.slice(0,q).filter(o=>o.kind===c.kind).length; });
  const tCars=carGeo.map((g,k)=>{ const mine=TRAFFIC.filter(c=>c.kind===k), n=Math.max(1,mine.length);
    const set=[[g.paint,carPaint],[g.glass,carGlass],[g.trim,carTrim]].map(([geo,mat])=>new T.InstancedMesh(geo,mat,n));
    for(let q=0;q<n;q++) set[0].setColorAt(q,Lc(CAR_COLORS[(k*3+q*2)%CAR_COLORS.length])); set.forEach(m=>{ m.count=mine.length; scene.add(m); }); return set; });
  const tHead=new T.InstancedMesh(new T.BoxGeometry(0.34,0.1,0.05), new T.MeshBasicMaterial({color:new T.Color().setRGB(7,6.6,5.8)}), TN*2);
  const tTail=new T.InstancedMesh(new T.BoxGeometry(0.32,0.11,0.04), new T.MeshBasicMaterial({color:new T.Color().setRGB(5,0.2,0.12)}), TN*2);
  const tGlow=new T.InstancedMesh(new T.PlaneGeometry(1.5,1.5), new T.MeshBasicMaterial(additive(new T.Color().setRGB(0.4,0.36,0.3), {map:poolTex})), TN*2);
  const tPool=new T.InstancedMesh(new T.PlaneGeometry(7,20).rotateX(-Math.PI/2), new T.MeshBasicMaterial(additive(new T.Color().setRGB(0.16,0.15,0.13), {map:poolTex})), TN);
  hideFromMirror(tPool); scene.add(tHead,tTail,tGlow,tPool);

  /* Cars parked along the city side, off the carriageway */
  {
    const spots=[], cols=[], busy=s=>STOPS.some(b=>Math.abs(s-b-BB_AHEAD)<5)||GANTRIES.some(g=>Math.abs(s-g.s)<5)||TURNS.some(t=>t.side>0&&Math.abs(s-t.s0+BOARD_LEAD)<17);
    const o=new T.Object3D(); CAR_KINDS.forEach(()=>{ spots.push([]); cols.push([]); });
    for(let z=60; z>-(END+300); z-=6.3){ if(Math.random()>(LOW?0.22:0.42)||busy(-z)||inGap(-z,1,LINK_W/2+5)||crowded(13.1,z,9)) continue;
      const k=Math.random()*CAR_KINDS.length|0; placeOnRoad(o,13.0+Math.random()*0.35,-0.04,z+Math.random()*0.7,(Math.random()<0.8?Math.PI:0)+(Math.random()-0.5)*0.06); o.updateMatrix();
      spots[k].push(o.matrix.clone()); cols[k].push(Lc(CAR_COLORS[Math.random()*CAR_COLORS.length|0])); }
    carGeo.forEach((g,k)=>{ if(!spots[k].length) return; const far={cell:90, reach:190};
      city.scatter(g.paint,carPaint,spots[k],{...far, colors:cols[k]}); city.scatter(g.glass,carGlass,spots[k],far); city.scatter(g.trim,carTrim,spots[k],far); });
  }
  const tM=new T.Matrix4(), tO=new T.Matrix4(), tD=new T.Object3D();
  const placeAt=(im,idx,base,x,y,z)=>{ tO.makeTranslation(x,y,z); im.setMatrixAt(idx, tM.multiplyMatrices(base,tO)); };
  /** Moves the traffic; returns the oncoming car the player has just hit, if any. */
  function updateTraffic(dt, carZ, carX){
    let hit=null;
    TRAFFIC.forEach((c,q)=>{
      c.z+=c.dir*c.sp*dt;
      const rel=c.z-carZ; if(rel>TR_BACK) c.z-=TR_SPAN; else if(rel<TR_BACK-TR_SPAN) c.z+=TR_SPAN;
      if(c.cool>0) c.cool-=dt; else if(Math.abs(c.x-carX)<1.95 && Math.abs(rel)<4.6){ hit=c; c.cool=1.2; }
      placeOnRoad(tD,c.x,0,c.z,c.dir>0?0:Math.PI); tD.updateMatrix();
      const B=tD.matrix;
      tCars[c.kind].forEach(m=>m.setMatrixAt(c.slot,B));
      const G=carGeo[c.kind], L=G.lamp, K=G.tail;
      [-1,1].forEach((sd,w)=>{ placeAt(tHead,q*2+w,B,sd*L.x,L.y,L.z); placeAt(tTail,q*2+w,B,sd*K.x,K.y,K.z); placeAt(tGlow,q*2+w,B,sd*L.x,L.y,L.z+0.12); });
      placeAt(tPool,q,B,0,0.045,10.5);
    });
    tCars.forEach(set=>set.forEach(m=>{ m.instanceMatrix.needsUpdate=true; })); [tHead,tTail,tGlow,tPool].forEach(m=>{ m.instanceMatrix.needsUpdate=true; });
    return hit;
  }

  /* Lighthouse out on the point, sweeping two beams across the night */
  // out in the sea channel between the two legs of the first U-turn
  const LH=(t=>t?bend(t.side*t.R,0,-(t.s0-24)):bend(-60,0,-400))(turnFor("marina"));
  const lhBeams=new T.Group();
  let lhFlare;
  {
    const lh=new T.Group(); lh.position.copy(LH); scene.add(lh);
    const white=new T.MeshStandardMaterial({color:Lc("#d9d6cf"), roughness:0.8});
    const redBand=new T.MeshStandardMaterial({color:Lc("#8d1d1d"), roughness:0.7});
    const rock=new T.Mesh(new T.CylinderGeometry(9,13,3,9), concrete); rock.position.y=-0.6; hideFromMirror(rock); lh.add(rock);
    for(let k=0;k<4;k++){ const seg=new T.Mesh(new T.CylinderGeometry(2.3-k*0.22-0.22,2.3-k*0.22,6,16), k%2?redBand:white); seg.position.y=1+k*6+3; lh.add(seg); }
    const room=new T.Mesh(new T.CylinderGeometry(1.5,1.5,2.2,12), new T.MeshBasicMaterial({color:new T.Color().setRGB(4,3.2,1.6)})); room.position.y=26.1; lh.add(room);
    const cap=new T.Mesh(new T.ConeGeometry(1.9,1.8,12), darkMetal); cap.position.y=28.1; lh.add(cap);
    lhBeams.position.y=26.1; lhBeams.userData.dyn=true; lh.add(lhBeams);
    const beamMat=new T.ShaderMaterial({transparent:true, depthWrite:false, blending:T.AdditiveBlending, side:T.DoubleSide, fog:false,
      vertexShader:"varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader:"varying vec2 vUv; void main(){ float a=pow(clamp(vUv.y,0.0,1.0),3.5)*0.035; gl_FragColor=vec4(vec3(1.0,0.9,0.7)*a,1.0); }"});
    [0,Math.PI].forEach(r=>{ const g=new T.ConeGeometry(16,300,24,1,true).translate(0,-150,0).rotateZ(Math.PI/2-0.03); const m=new T.Mesh(g,beamMat); m.rotation.y=r; lhBeams.add(m); });
    lhFlare=new T.Sprite(new T.SpriteMaterial(additive(new T.Color().setRGB(4,3.4,2.2), {map:dotTex, fog:false})));
    lhFlare.position.y=26.1; lhFlare.scale.setScalar(10); lh.add(lhFlare);
  }

  /* Fishing boats bobbing on the sea */
  const BOATS=small?10:18, boatPos=new Float32Array(BOATS*3), boatSeed=[];
  for(let q=0, tries=0;q<BOATS&&tries<400;tries++){ const bx=-24-Math.random()*60, bz=80-Math.random()*(END+500); if(crowded(bx,bz,12)||inClearing(bx,bz)) continue;
    const p=bend(bx,0,bz); boatSeed.push({x:p.x, z:p.z, ph:Math.random()*6.28, v:(Math.random()-0.5)*0.6}); q++; }
  const boatGeo=new T.BufferGeometry(); boatGeo.setAttribute("position",new T.BufferAttribute(boatPos,3));
  const boatCol=new Float32Array(BOATS*3); for(let q=0;q<BOATS;q++){ const w=Math.random()<0.25; boatCol.set(w?[2.4,0.5,0.3]:[2.6,2.0,1.2],q*3); }
  boatGeo.setAttribute("color",new T.BufferAttribute(boatCol,3));
  const boats=new T.Points(boatGeo,new T.PointsMaterial({size:3, sizeAttenuation:false, vertexColors:true, map:dotTex, fog:false, transparent:true, depthWrite:false, blending:T.AdditiveBlending}));
  boats.frustumCulled=false; scene.add(boats);

  const tmpM=new T.Vector3();

  /* A plane on approach to Beirut airport, blinking */
  const plane=new T.Group(); skyGroup.add(plane);
  const beaconR=new T.Sprite(new T.SpriteMaterial(additive(new T.Color().setRGB(6,0.4,0.3), {map:dotTex, fog:false})));
  const beaconW=new T.Sprite(new T.SpriteMaterial(additive(new T.Color().setRGB(6,6,7), {map:dotTex, fog:false})));
  beaconR.scale.setScalar(9); beaconW.scale.setScalar(12); beaconW.position.x=6; plane.add(beaconR,beaconW);

  /* Rain: drops fall from the sky in a box that travels with the camera. They're drawn as short
     streaks along their motion relative to the camera, so they slant when the car is moving,
     and they burst into small splashes when they hit the ground. */
  const RN=LOW?(small?260:700):small?600:1700, RBOX=38, RTOP=22, WIND_X=2.4, WIND_Z=0.9, SPLASH=LOW?60:small?100:200;
  const rPos=new Float32Array(RN*6), drops=[];
  const rGeo=new T.BufferGeometry(); rGeo.setAttribute("position",new T.BufferAttribute(rPos,3));
  const rain=new T.LineSegments(rGeo,new T.LineBasicMaterial({color:new T.Color().setRGB(0.55,0.60,0.70), vertexColors:true, transparent:true, opacity:0.30, blending:T.AdditiveBlending, depthWrite:false}));
  { const rc=new Float32Array(RN*6); for(let q=0;q<RN;q++){ const b=0.35+Math.random()*0.65; rc.set([b,b,b,0,0,0],q*6); } rGeo.setAttribute("color",new T.BufferAttribute(rc,3)); }   // each streak fades out along its tail
  hideFromMirror(rain); rain.frustumCulled=false; scene.add(rain);
  const spPos=new Float32Array(SPLASH*3), spCol=new Float32Array(SPLASH*3), spLife=new Float32Array(SPLASH); let spHead=0;
  const spGeo=new T.BufferGeometry(); spGeo.setAttribute("position",new T.BufferAttribute(spPos,3)); spGeo.setAttribute("color",new T.BufferAttribute(spCol,3));
  const splashes=new T.Points(spGeo,new T.PointsMaterial({size:0.16, map:dotTex, vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false}));
  hideFromMirror(splashes); splashes.frustumCulled=false; scene.add(splashes);
  const sA=new T.Vector3(), sB=new T.Vector3(), rainCam=new T.Vector3(), rainCamPrev=new T.Vector3();
  const reseed=(d,cx,cz,top)=>{ d.x=cx+(Math.random()-0.5)*2*RBOX; d.z=cz+(Math.random()-0.5)*2*RBOX; d.y=top?RTOP+Math.random()*6:Math.random()*RTOP; d.v=22+Math.random()*9; return d; };
  for(let q=0;q<RN;q++) drops.push(reseed({},0,0,false));
  let rainReady=false, rainN=RN;
  function updateRain(dt,cam){
    if(!rainReady){ drops.forEach(d=>reseed(d,cam.x,cam.z,false)); rainCamPrev.copy(cam); rainReady=true; }
    // the camera's own velocity, so streaks slant the way rain does from a moving car
    rainCam.copy(cam).sub(rainCamPrev).divideScalar(Math.max(dt,1e-4)); rainCamPrev.copy(cam);
    const k=0.021, cvx=Math.max(-22,Math.min(22,rainCam.x)), cvz=Math.max(-22,Math.min(22,rainCam.z));   // capped, so it always reads as falling
    for(let q=0;q<rainN;q++){ const d=drops[q];
      d.x+=WIND_X*dt; d.z+=WIND_Z*dt; d.y-=d.v*dt;
      if(d.y<0){
        const i=spHead; spHead=(spHead+1)%SPLASH; spPos[i*3]=d.x; spPos[i*3+1]=0.06; spPos[i*3+2]=d.z; spLife[i]=0.22;
        reseed(d,cam.x,cam.z,true);
      }
      // keep the box centred on the camera
      if(d.x-cam.x>RBOX) d.x-=2*RBOX; else if(d.x-cam.x<-RBOX) d.x+=2*RBOX;
      if(d.z-cam.z>RBOX) d.z-=2*RBOX; else if(d.z-cam.z<-RBOX) d.z+=2*RBOX;
      const o=q*6; rPos[o]=d.x; rPos[o+1]=d.y; rPos[o+2]=d.z;
      rPos[o+3]=d.x-(WIND_X-cvx)*k; rPos[o+4]=d.y+d.v*k; rPos[o+5]=d.z-(WIND_Z-cvz)*k;
    }
    rGeo.attributes.position.needsUpdate=true;
    for(let i=0;i<SPLASH;i++){ if(spLife[i]>0){ spLife[i]-=dt; const f=Math.max(0,spLife[i]/0.22)*0.7; spCol[i*3]=f*0.8; spCol[i*3+1]=f*0.88; spCol[i*3+2]=f; } else spCol[i*3]=spCol[i*3+1]=spCol[i*3+2]=0; }
    spGeo.attributes.color.needsUpdate=true; spGeo.attributes.position.needsUpdate=true;
  }

  /* Fireworks over the city when you reach the last stop */
  const FW=LOW?(small?600:900):small?1200:2400, fwPos=new Float32Array(FW*3), fwVel=new Float32Array(FW*3), fwCol=new Float32Array(FW*3), fwBase=new Float32Array(FW*3), fwLife=new Float32Array(FW);
  let fwHead=0, fwNext=0.4;
  const fwGeo=new T.BufferGeometry(); fwGeo.setAttribute("position",new T.BufferAttribute(fwPos,3)); fwGeo.setAttribute("color",new T.BufferAttribute(fwCol,3));
  const fireworks=new T.Points(fwGeo,new T.PointsMaterial({size:2.8, map:dotTex, vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false, fog:false}));
  fireworks.frustumCulled=false; scene.add(fireworks);
  const fwPalette=["#ffb15e","#a9c6ff","#8fd6c0","#ff6b8b","#fff1c9"];
  function burst(x,y,z){
    const c=new T.Color(fwPalette[Math.random()*fwPalette.length|0]).multiplyScalar(9);
    const n=small?110:190, sp=14+Math.random()*10, ring=Math.random()<0.3;
    for(let q=0;q<n;q++){
      const k=fwHead; fwHead=(fwHead+1)%FW;
      let dx,dy,dz;
      if(ring){ const a=q/n*Math.PI*2; dx=Math.cos(a); dy=Math.sin(a); dz=(Math.random()-0.5)*0.15; }
      else { const u=Math.random()*2-1, a=Math.random()*Math.PI*2, r=Math.sqrt(1-u*u); dx=r*Math.cos(a); dy=u; dz=r*Math.sin(a); }
      const s=sp*(0.8+Math.random()*0.25);
      fwPos.set([x,y,z],k*3); fwVel.set([dx*s,dy*s,dz*s],k*3); fwBase.set([c.r,c.g,c.b],k*3); fwLife[k]=1.6+Math.random()*0.9;
    }
  }
  let fwHot=0;
  function updateFireworks(dt,t,cz,on){
    if(!on && fwHot<=0) return;
    fwHot-=dt;
    if(on){ fwNext-=dt; if(fwNext<=0){ fwNext=0.35+Math.random()*0.8; fwHot=3.5; const p=bend(-40+Math.random()*70, 20+Math.random()*18, cz-100-Math.random()*90, sA); burst(p.x,p.y,p.z); } }
    const drag=Math.exp(-dt*1.1);
    for(let k=0;k<FW;k++){
      if(fwLife[k]<=0){ if(fwCol[k*3]!==0){ fwCol[k*3]=fwCol[k*3+1]=fwCol[k*3+2]=0; } continue; }
      fwLife[k]-=dt; const i3=k*3;
      fwVel[i3]*=drag; fwVel[i3+1]=fwVel[i3+1]*drag-7*dt; fwVel[i3+2]*=drag;
      fwPos[i3]+=fwVel[i3]*dt; fwPos[i3+1]+=fwVel[i3+1]*dt; fwPos[i3+2]+=fwVel[i3+2]*dt;
      const f=Math.pow(Math.max(0,Math.min(1,fwLife[k])),1.5)*(fwLife[k]<0.6?(0.5+0.5*Math.sin(t*40+k)):1);
      fwCol[i3]=fwBase[i3]*f; fwCol[i3+1]=fwBase[i3+1]*f; fwCol[i3+2]=fwBase[i3+2]*f;
    }
    fwGeo.attributes.position.needsUpdate=true; fwGeo.attributes.color.needsUpdate=true;
  }

  /* ---------- U-turn set pieces ---------- */
  // Each piece is built in a "hairpin frame": origin at the turn centre, -z pointing into the
  // bend, +z back down the channel between the two legs (which sit at x = ±R).
  const ZONES=[], sceneUpdates=[];
  let pieceAt=null;
  const addUpdate=fn=>sceneUpdates.push({fn, at:pieceAt});
  const hairpinFrame=t=>{ const g=new T.Group(); pieceAt=g.position; g.position.copy(turnCentre(t)); g.rotation.y=-yawAt(t.s0); scene.add(g); g.updateMatrixWorld(); return g; };
  const glowPoints=(n,size,extra)=>{ const pos=new Float32Array(n*3), col=new Float32Array(n*3), geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.BufferAttribute(pos,3)); geo.setAttribute("color",new T.BufferAttribute(col,3));
    const p=new T.Points(geo,new T.PointsMaterial(Object.assign({size, map:dotTex, vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false},extra)));
    p.frustumCulled=false; return {p,pos,col,geo}; };

  /** A small coloured geometry for merged stone, wood and canvas pieces (drawn with city.solidV). */
  const piece=(g,hex,x=0,y=0,z=0,ry=0)=>{ let o=g.index?g.toNonIndexed():g; o.deleteAttribute("uv"); o.rotateY(ry).translate(x,y,z); const c=Lc(hex), n=o.attributes.position.count, a=new Float32Array(n*3); for(let i=0;i<n;i++) a.set([c.r,c.g,c.b],i*3); o.setAttribute("color",new T.BufferAttribute(a,3)); return o; };
  const build=(parent,parts)=>{ const m=new T.Mesh(T.BufferGeometryUtils.mergeBufferGeometries(parts),city.solidV); parent.add(m); return m; };
  const warmBulb=new T.MeshBasicMaterial({color:new T.Color().setRGB(4.2,2.7,1.3)});

  /* 1. The Marina: moored yachts, a lit timber jetty and quay lamps */
  turnsFor("marina").forEach(t=>{
    const F=hairpinFrame(t);
    ZONES.push({name:SECTIONS[t.section].title, scene:SECTIONS[t.section].sceneName, light:Lc("#4f7088"), no:t.no, from:t.s0-40, to:t.s0+t.len+40, fog:Lc("#122230"), centre:F.position.clone(), focus:F.localToWorld(new T.Vector3(0,5,45)), pull:0.75});
    const JP=[piece(new T.BoxGeometry(3.4,0.3,82),"#7a5a3c",0,-0.35,84)];
    for(let z=46;z<124;z+=6) [-1,1].forEach(sd=>JP.push(piece(new T.CylinderGeometry(0.16,0.18,3,8),"#4a3626",sd*1.6,-0.6,z)));
    for(let k=0;k<8;k++) JP.push(piece(new T.CylinderGeometry(0.05,0.07,3,8),"#2a2c30",(k%2?1:-1)*1.45,1.2,48+k*10));
    build(F,JP);
    for(let k=0;k<8;k++){ const b=new T.Mesh(new T.SphereGeometry(0.17,10,8),warmBulb); b.position.set((k%2?1:-1)*1.45,2.85,48+k*10); F.add(b); }
    const jl=glowPoints(8,3.4,{fog:true}); for(let k=0;k<8;k++){ jl.pos.set([(k%2?1:-1)*1.45,2.85,48+k*10],k*3); jl.col.set([0.5,0.32,0.15],k*3); } F.add(jl.p);
    /* a motor yacht: flared hull, stepped decks, dark window bands */
    const deckPlan=(L,W,y0,y1,flare)=>{ const pos=[], N2=14, half=(u)=>W*Math.pow(Math.max(0,1-Math.pow(u,3.2)),0.6), ring=(y,k)=>{ const out=[]; for(let i=0;i<=N2;i++){ const u=i/N2; out.push([-L*0.42+u*L*(0.9+0.06*k),y,half(u)*k]); } return out; };
      const A=ring(y0,flare), B=ring(y1,1), q=(a,b,c,d)=>pos.push(...a,...b,...c,...b,...d,...c), m=p=>[p[0],p[1],-p[2]];
      for(let i=0;i<N2;i++){ q(A[i],A[i+1],B[i],B[i+1]); q(m(A[i+1]),m(A[i]),m(B[i+1]),m(B[i])); q(B[i],B[i+1],m(B[i]),m(B[i+1])); } q(A[0],B[0],m(A[0]),m(B[0]));
      const g=new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(pos,3)); g.computeVertexNormals(); return g; };
    const yG=T.BufferGeometryUtils.mergeBufferGeometries([piece(deckPlan(11,1.75,-0.5,1.35,0.72),"#d9dbde"),piece(deckPlan(11.1,1.78,1.0,1.12,1),"#1c2a40"),piece(deckPlan(6.4,1.3,1.35,2.45,1.04),"#e4e5e7",-0.6),piece(deckPlan(3.6,1.05,2.6,3.2,1.06),"#dfe1e4",-1.0),piece(new T.BoxGeometry(3.4,0.08,2.1),"#eceded",-1.6,4.1,0),piece(new T.CylinderGeometry(0.05,0.07,2.4,6),"#c9ccd0",-1.4,5.2,0),piece(new T.BoxGeometry(0.06,0.9,1.9),"#c9ccd0",-2.9,3.65,0),piece(new T.BoxGeometry(2.4,0.1,2.6),"#8a6a48",-4.2,1.38,0)]);
    const YN=14, yachts=[], yHull=new T.InstancedMesh(yG,city.solidV,YN), yWin=new T.InstancedMesh(deckPlan(6.5,1.33,1.72,2.12,1),new T.MeshBasicMaterial({color:0xffffff}),YN), mast=glowPoints(YN,1.5,{fog:true});
    yWin.geometry.translate(-0.6,0,0); [yHull,yWin].forEach(im=>{ im.userData.dyn=true; F.add(im); }); F.add(mast.p);
    for(let k=0;k<YN;k++){ const side=k%2?1:-1, y=new T.Object3D(); y.position.set(side*(8.2+Math.random()),-1.2,50+Math.floor(k/2)*10+Math.random()*2); y.rotation.y=side>0?0:Math.PI; y.scale.setScalar(0.85+Math.random()*0.35);
      yachts.push({y, ph:Math.random()*6.28}); yWin.setColorAt(k,Math.random()<0.65?new T.Color().setRGB(1.1,0.72,0.38):new T.Color().setRGB(0.02,0.025,0.035)); }
    const lp=new T.Vector3();
    addUpdate((tt)=>{
      yachts.forEach((Y,k)=>{ Y.y.position.y=-1.2+Math.sin(tt*1.1+Y.ph)*0.08; Y.y.rotation.x=Math.sin(tt*0.9+Y.ph)*0.025; Y.y.updateMatrix(); yHull.setMatrixAt(k,Y.y.matrix); yWin.setMatrixAt(k,Y.y.matrix);
        lp.set(-1.4,6.5,0).applyMatrix4(Y.y.matrix); mast.pos.set([lp.x,lp.y,lp.z],k*3); mast.col.set([1.6,1.6,1.7],k*3); });
      yHull.instanceMatrix.needsUpdate=yWin.instanceMatrix.needsUpdate=true; mast.geo.attributes.position.needsUpdate=true; mast.geo.attributes.color.needsUpdate=true;
    });
  });

  /* 2. Downtown: festoon lights over a shopping street, and a stone clock tower in the square behind it.
     The shops themselves are part of the city (see the skyline above). */
  turnsFor("neon").forEach(t=>{
    const F=hairpinFrame(t);
    ZONES.push({name:SECTIONS[t.section].title, scene:SECTIONS[t.section].sceneName, no:t.no, from:t.s0-40, to:t.s0+t.len+40, fog:Lc("#211c2a"), light:Lc("#8a5a78"), centre:F.position.clone(), focus:F.localToWorld(new T.Vector3(0,17,0)), pull:0.45});
    const st="#b49c74", dk="#8d7853", P=[piece(new T.BoxGeometry(9,1,9),dk,0,0.5,0),piece(new T.BoxGeometry(6.4,18,6.4),st,0,9,0),piece(new T.BoxGeometry(7.2,0.6,7.2),dk,0,9,0),piece(new T.BoxGeometry(7.4,0.8,7.4),dk,0,18.3,0),piece(new T.BoxGeometry(5.8,7,5.8),st,0,22,0),piece(new T.BoxGeometry(6.8,0.7,6.8),dk,0,25.8,0),piece(new T.CylinderGeometry(2.3,2.6,3.4,8),st,0,27.8,0),piece(new T.SphereGeometry(2.4,16,8,0,6.3,0,1.6),"#5c6b62",0,29.4,0),piece(new T.CylinderGeometry(0.06,0.1,3,6),dk,0,33,0)];
    [-1,1].forEach(a=>[-1,1].forEach(b=>P.push(piece(new T.BoxGeometry(0.7,17,0.7),dk,a*3.1,9,b*3.1))));
    build(F,P);
    const dial=(()=>{ const c=document.createElement("canvas"); c.width=c.height=256; const g=c.getContext("2d"); g.fillStyle="#f3e6c4"; g.beginPath(); g.arc(128,128,126,0,7); g.fill(); g.strokeStyle="#1d1712"; g.lineCap="round"; g.lineWidth=8; g.beginPath(); g.arc(128,128,120,0,7); g.stroke();
      for(let k=0;k<12;k++){ const a=k*Math.PI/6; g.lineWidth=k%3?5:10; g.beginPath(); g.moveTo(128+Math.sin(a)*92,128-Math.cos(a)*92); g.lineTo(128+Math.sin(a)*108,128-Math.cos(a)*108); g.stroke(); }
      const now=new Date(), mi=now.getMinutes()/60, hr=(now.getHours()%12+mi)/12; [[hr,56,11],[mi,86,7]].forEach(([u,l,w])=>{ g.lineWidth=w; g.beginPath(); g.moveTo(128,128); g.lineTo(128+Math.sin(u*6.283)*l,128-Math.cos(u*6.283)*l); g.stroke(); });
      const tx=new T.CanvasTexture(c); tx.encoding=T.sRGBEncoding; return tx; })();
    const dialM=new T.MeshBasicMaterial({map:dial, color:new T.Color().setRGB(1.15,1.0,0.75), transparent:true});
    for(let k=0;k<4;k++){ const d=new T.Mesh(new T.PlaneGeometry(4.2,4.2),dialM); d.position.set(Math.sin(k*Math.PI/2)*2.95,22,Math.cos(k*Math.PI/2)*2.95); d.rotation.y=k*Math.PI/2; F.add(d); }
    // festoon bulbs, strung pole to pole above the billboards
    const wires=[], bulbs=[], poles=[], v=new T.Vector3(), o=new T.Object3D();
    for(let s=t.s0-24;s<=t.s0+t.len+24;s+=11){ if(STOPS.some(b=>Math.abs(s-b-BB_AHEAD)<6)||inGap(s,1)||inGap(s,-1)) continue;
      [-11.6,11.6].forEach(x=>{ placeOnRoad(o,x,0,-s); o.updateMatrix(); poles.push(new T.CylinderGeometry(0.07,0.11,9.4,8).translate(0,4.7,0).applyMatrix4(o.matrix)); });
      let last=null; for(let q=0;q<=16;q++){ const u=q/16, x=-11.6+u*23.2, y=9.3-Math.sin(u*Math.PI)*1.1; bend(x,y,-s,v); if(last) wires.push(...last,v.x,v.y,v.z); last=[v.x,v.y,v.z]; if(q>0&&q<16) bulbs.push([v.x,v.y-0.12,v.z]); } }
    if(poles.length){ scene.add(new T.Mesh(T.BufferGeometryUtils.mergeBufferGeometries(poles),darkMetal));
      const wg=new T.BufferGeometry(); wg.setAttribute("position",new T.Float32BufferAttribute(wires,3)); const wl=new T.LineSegments(wg,new T.LineBasicMaterial({color:Lc("#15161a")})); wl.frustumCulled=false; scene.add(wl);
      const im=new T.InstancedMesh(new T.SphereGeometry(0.09,8,6),warmBulb,bulbs.length), m4=new T.Matrix4(); bulbs.forEach((b,k)=>im.setMatrixAt(k,m4.makeTranslation(...b))); scene.add(im);
      const gl=glowPoints(bulbs.length,0.9,{fog:true}); bulbs.forEach((b,k)=>{ gl.pos.set(b,k*3); gl.col.set([0.55,0.33,0.14],k*3); }); scene.add(gl.p); }
  });

  /* Business district: glass towers (built with the city) round a plaza with a lit fountain */
  turnsFor("grid").forEach(t=>{
    const F=hairpinFrame(t);
    ZONES.push({name:SECTIONS[t.section].title, scene:SECTIONS[t.section].sceneName, no:t.no, from:t.s0-40, to:t.s0+t.len+40, fog:Lc("#16202c"), light:Lc("#6f8fb0"), centre:F.position.clone(), focus:F.localToWorld(new T.Vector3(0,24,0)), pull:0.5});
    const deck=new T.Mesh(new T.CylinderGeometry(40,40,0.3,72),paving); deck.position.y=0; hideFromMirror(deck); F.add(deck);
    const P=[]; for(let k=0;k<18;k++){ const a=k/18*Math.PI*2; P.push(piece(new T.BoxGeometry(3,0.7,1.1),"#6d6a64",Math.cos(a)*36,0.5,Math.sin(a)*36,-a+Math.PI/2),piece(new T.SphereGeometry(1.15,10,7).scale(1.2,0.75,0.6),"#3f5c33",Math.cos(a)*36,1.2,Math.sin(a)*36,-a+Math.PI/2)); }
    P.push(piece(new T.CylinderGeometry(4.4,4.6,0.7,32),"#77736b",0,0.5,-30));
    build(F,P);
    const jets=glowPoints(LOW?90:180,0.5,{fog:true}); F.add(jets.p);
    // red aviation lights on the three tallest roofs
    const av=glowPoints(3,5,{fog:false}); [[0,89,-8],[18,73,6],[-19,61,4]].forEach((p,k)=>av.pos.set(p,k*3)); F.add(av.p);
    addUpdate((tt)=>{ const n=jets.pos.length/3;
      for(let k=0;k<n;k++){ const a=(k%9)/9*Math.PI*2, u=(tt*0.7+k*0.618)%1, rr=1.2+u*2.4; jets.pos.set([Math.cos(a)*rr,0.9+u*(1-u)*13,-30+Math.sin(a)*rr],k*3); const f=0.55*(1-u*0.6); jets.col.set([f*0.75,f*0.9,f],k*3); }
      jets.geo.attributes.position.needsUpdate=true; jets.geo.attributes.color.needsUpdate=true;
      const on=Math.pow(0.5+0.5*Math.sin(tt*2.2),4)*5; for(let k=0;k<3;k++) av.col.set([on,on*0.08,on*0.05],k*3); av.geo.attributes.color.needsUpdate=true; });
  });

  /* 3. Luna Park: a lit Ferris wheel turning over the water, a nod to the one on Beirut's corniche */
  turnsFor("luna").forEach(t=>{
    const F=hairpinFrame(t);
    ZONES.push({name:SECTIONS[t.section].title, scene:SECTIONS[t.section].sceneName, light:Lc("#a07850"), no:t.no, from:t.s0-40, to:t.s0+t.len+40, fog:Lc("#231e22"), centre:F.position.clone(), focus:F.localToWorld(new T.Vector3(0,30,14)), pull:0.85});
    const island=new T.Mesh(new T.CylinderGeometry(20,23,2.4,40),concrete); island.position.set(0,-0.8,14); hideFromMirror(island); F.add(island);
    const wheel=new T.Group(); wheel.userData.dyn=true; wheel.position.set(0,32,14); F.add(wheel);
    const Rw=26;
    { const parts=[-1.2,1.2].map(z=>new T.TorusGeometry(Rw,0.32,8,120).translate(0,0,z).toNonIndexed());
      for(let k=0;k<16;k++){ const a=k*Math.PI/8; parts.push(new T.BoxGeometry(0.18,Rw,0.18).translate(0,Rw/2,0).rotateZ(a).toNonIndexed()); }
      parts.forEach(p=>p.deleteAttribute("uv"));
      wheel.add(new T.Mesh(T.BufferGeometryUtils.mergeBufferGeometries(parts),metal)); }
    wheel.add(new T.Mesh(new T.CylinderGeometry(1.6,1.6,3.4,20).rotateX(Math.PI/2),darkMetal));
    [-1,1].forEach(sx=>[-1,1].forEach(sz=>{ const leg=new T.Mesh(new T.BoxGeometry(0.6,36,0.6),darkMetal); leg.position.set(sx*9,32-18+0.6,14+sz*3); leg.rotation.z=sx*0.27; leg.rotation.x=-sz*0.08; F.add(leg); }));
    // enclosed cabins: painted base and roof, lit windows between
    const gd=new T.Object3D(), gondM=new T.InstancedMesh(T.BufferGeometryUtils.mergeBufferGeometries([piece(new T.CylinderGeometry(1.15,0.95,0.9,10),"#ffffff",0,-0.75,0),piece(new T.CylinderGeometry(0.35,1.3,0.5,10),"#ffffff",0,1.0,0),...[0,1,2,3,4].map(k=>piece(new T.BoxGeometry(0.09,1.1,0.09),"#ffffff",Math.cos(k*1.257)*1.12,0.25,Math.sin(k*1.257)*1.12)),piece(new T.BoxGeometry(0.1,0.7,0.1),"#888888",0,1.5,0)]),city.solidV,16);
    const gondW=new T.InstancedMesh(new T.CylinderGeometry(1.02,1.02,1.05,10,1,true).translate(0,0.24,0),new T.MeshBasicMaterial({color:new T.Color().setRGB(1.0,0.74,0.42)}),16);
    ["#b8322a","#e0b040","#2f6f8f","#e8e2d4"].forEach((c,k)=>{ for(let q=k;q<16;q+=4) gondM.setColorAt(q,Lc(c)); });
    [gondM,gondW].forEach(m=>{ m.userData.dyn=true; F.add(m); });
    // the fairground at its foot: striped stalls and a carousel
    { const P=[], pal=["#b0302a","#d9a53a","#2f6d86","#3f7d4f"];
      for(let k=0;k<9;k++){ const a=0.2+k*0.36+(k>4?1.6:0), x=Math.cos(a)*16.5, z=14+Math.sin(a)*16.5, ry=-a-Math.PI/2; P.push(piece(new T.BoxGeometry(3.2,1.1,2.2),"#d8cdb8",x,0.95,z,ry));
        for(let q=0;q<8;q++) P.push(piece(new T.CylinderGeometry(0.05,2.5,1.3,1,1,true,q*Math.PI/4,Math.PI/4),q%2?"#e9e2d2":pal[k%4],x,3.75,z,ry));
        [-1.4,1.4].forEach(u=>P.push(piece(new T.CylinderGeometry(0.05,0.05,2.8,6),"#cfc8b8",x+Math.cos(-ry)*u,1.8,z+Math.sin(-ry)*u)));
        const b=new T.Mesh(new T.SphereGeometry(0.22,8,6),warmBulb); b.position.set(x,2.9,z); F.add(b); }
      build(F,P); }
    const caro=new T.Group(); caro.userData.dyn=true; caro.position.set(0,0.4,30); F.add(caro);
    { const P=[piece(new T.CylinderGeometry(4,4.1,0.5,24),"#a8432f",0,0.25,0),piece(new T.CylinderGeometry(0.8,0.8,3.4,12),"#e2c46a",0,2,0)]; for(let q=0;q<16;q++) P.push(piece(new T.CylinderGeometry(0.2,4.5,1.7,1,1,true,q*Math.PI/8,Math.PI/8),q%2?"#efe6d2":"#a8332c",0,4.5,0));
      for(let k=0;k<10;k++){ const a=k*0.628; P.push(piece(new T.CylinderGeometry(0.04,0.04,3.2,6),"#e2c46a",Math.cos(a)*3.1,2,Math.sin(a)*3.1),piece(new T.SphereGeometry(0.5,8,6).scale(1.5,0.8,0.55),"#e9e4da",Math.cos(a)*3.1,1.6,Math.sin(a)*3.1,-a+Math.PI/2)); }
      build(caro,P); const rim=glowPoints(28,0.8,{fog:true}); for(let k=0;k<28;k++){ const a=k/28*6.283; rim.pos.set([Math.cos(a)*4.5,3.7,Math.sin(a)*4.5],k*3); rim.col.set([2.4,1.6,0.75],k*3); } caro.add(rim.p); }
    const RB=128, SB=16*6, wl=glowPoints(RB+SB,1.3,{fog:true});
    const local=[]; for(let k=0;k<RB;k++){ const a=k/RB*Math.PI*2; local.push([Math.cos(a)*Rw,Math.sin(a)*Rw]); }
    for(let k=0;k<16;k++) for(let q=1;q<=6;q++){ const a=k*Math.PI/8+Math.PI/2, r=q/6*Rw*0.94; local.push([Math.cos(a)*r,Math.sin(a)*r]); }
    wheel.add(wl.p); wl.p.position.z=1.4;
    const wc=new T.Color(), wcA=new T.Color().setRGB(1.0,0.22,0.16), wcB=new T.Color().setRGB(0.9,0.95,1.0);
    addUpdate((tt)=>{
      const rot=tt*0.09; wheel.rotation.z=rot;
      local.forEach(([x,y],k)=>{ wl.pos[k*3]=x; wl.pos[k*3+1]=y; wl.pos[k*3+2]=0;
        const chase=k<RB?0.5+0.5*Math.sin(k*0.35-tt*5):0.5+0.5*Math.sin((k-RB)%6*1.2-tt*4);
        wc.setRGB(1.0,0.72,0.40).lerp(k<RB?wcA:wcB,k<RB?0.85*(0.5+0.5*Math.sin(tt*0.25)):0.35).multiplyScalar(1.3+chase*1.5); wl.col[k*3]=wc.r; wl.col[k*3+1]=wc.g; wl.col[k*3+2]=wc.b; });
      wl.geo.attributes.position.needsUpdate=true; wl.geo.attributes.color.needsUpdate=true;
      for(let k=0;k<16;k++){ const a=k*Math.PI/8+rot; gd.position.set(Math.cos(a)*Rw,32+Math.sin(a)*Rw-1.8,14); gd.rotation.z=Math.sin(tt*1.3+k)*0.03; gd.updateMatrix(); gondM.setMatrixAt(k,gd.matrix); gondW.setMatrixAt(k,gd.matrix); }
      gondM.instanceMatrix.needsUpdate=gondW.instanceMatrix.needsUpdate=true; caro.rotation.y=tt*0.35;
    });
  });

  /* Billboards (the catalogue): overhead signs spanning the road a little past each stop,
     facing the approaching car, built like the section gantries. Click one to open it. */
  const panels=[], panelMeshes=[];
  const bbGroup=new T.Group(); scene.add(bbGroup);
  {
    const PY=BB_Y+BB_H/2, top=BB_Y+BB_H+0.6;
    const postG=new T.BoxGeometry(0.35,top,0.35).translate(0,top/2,0);
    DATA.forEach((it,i)=>{
      const g=new T.Group(); placeOnRoad(g,0,0,-STOPS[i]-BB_AHEAD); bbGroup.add(g);
      [-12.7,12.3].forEach(x=>{ const p=new T.Mesh(postG,darkMetal); p.position.x=x; g.add(p); });
      const beam=new T.Mesh(new T.BoxGeometry(25.4,0.5,0.5),darkMetal); beam.position.set(-0.2,top-0.25,-0.2); g.add(beam);
      const fr=new T.Mesh(new T.BoxGeometry(BB_W+0.5,BB_H+0.5,0.4),darkMetal); fr.position.set(0,PY,-0.2); g.add(fr);
      const mat=new T.MeshBasicMaterial({color:new T.Color().setScalar(0.7)});
      const sweep={value:-1};
      mat.onBeforeCompile=sh=>{ sh.uniforms.uSweep=sweep;
        sh.fragmentShader="uniform float uSweep;\n"+sh.fragmentShader.replace("#include <map_fragment>",
          "#include <map_fragment>\n float sw=smoothstep(0.07,0.0,abs(vUv.x+vUv.y*0.3-uSweep)); diffuseColor.rgb+=diffuseColor.rgb*sw*1.8+vec3(0.06,0.065,0.08)*sw;"); };
      const pnl=new T.Mesh(new T.PlaneGeometry(BB_W,BB_H),mat); pnl.position.set(0,PY,0.01); pnl.userData.stop=i; g.add(pnl); panelMeshes.push(pnl);
      const lip=new T.Mesh(new T.BoxGeometry(BB_W,0.06,0.08),new T.MeshBasicMaterial({color:new T.Color().setRGB(2.6,2.4,2.2)})); lip.position.set(0,BB_Y-0.15,0.1); g.add(lip);
      panels.push({mat, glow:0, flick:0, sweep, lip:lip.material});
    });
  }

  function wrapText(g,text,maxW){ const out=[]; let line=""; text.split(" ").forEach(w=>{ const t=line?line+" "+w:w; if(g.measureText(t).width>maxW && line){ out.push(line); line=w; } else line=t; }); if(line) out.push(line); return out; }
  function hexA(hex,a){ const n=parseInt(hex.slice(1),16); return `rgba(${n>>16},${(n>>8)&255},${n&255},${a})`; }
  function drawPanel(it,i){
    const W=1280,H=720,c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d"); const acc=KIND[it.kind];
    g.fillStyle="#05070d"; g.fillRect(0,0,W,H);
    const gr=g.createRadialGradient(160,0,0,160,0,1000); gr.addColorStop(0,hexA(acc,0.2)); gr.addColorStop(1,"rgba(0,0,0,0)"); g.fillStyle=gr; g.fillRect(0,0,W,H);
    g.fillStyle="rgba(255,255,255,0.022)"; for(let y=0;y<H;y+=6) g.fillRect(0,y,W,2);
    const M=72;
    g.fillStyle=acc; g.fillRect(M,M,140,4);
    try{ g.letterSpacing="5px"; }catch(e){}
    g.font='400 24px "JetBrains Mono", monospace'; g.fillStyle="rgba(225,232,250,.6)"; g.textAlign="left"; g.fillText(`NO. ${pad(i+1)} / ${pad(N)}`,M,M+52);
    g.textAlign="right"; g.fillStyle=acc; g.fillText(it.kind.toUpperCase(),W-M,M+52);
    if(it.period){ g.fillStyle="rgba(225,232,250,.6)"; g.fillText(it.period.toUpperCase(),W-M,M+90); }
    try{ g.letterSpacing="0px"; }catch(e){}
    g.textAlign="left";
    let size=it.kind==="Driver"?112:92; g.font=`700 ${size}px Unbounded, sans-serif`;
    while(g.measureText(it.title).width>W-2*M && size>44){ size-=4; g.font=`700 ${size}px Unbounded, sans-serif`; }
    g.fillStyle="#f5f7fc"; g.fillText(it.title,M,262);
    g.font='500 40px "Hanken Grotesk", sans-serif'; g.fillStyle=acc; g.fillText(it.subtitle,M,326);
    let y=410;
    if(it.groups){
      const cw=(W-2*M)/3;
      it.groups.forEach(([h,list],k)=>{ const x=M+k*cw; try{g.letterSpacing="4px";}catch(e){} g.font='400 22px "JetBrains Mono", monospace'; g.fillStyle=acc; g.fillText(h.toUpperCase(),x,y); try{g.letterSpacing="0px";}catch(e){}
        g.font='400 29px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(228,233,244,.9)"; list.forEach((s,j)=>g.fillText(s,x,y+46+j*36)); });
    } else if(it.list){
      g.font='400 30px "Hanken Grotesk", sans-serif';
      it.list.forEach((s,j)=>{ g.fillStyle=acc; g.font='400 22px "JetBrains Mono", monospace'; g.fillText(pad(j+1),M,y+j*46); g.font='400 30px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(228,233,244,.9)"; g.fillText(s,M+56,y+j*46); });
    } else if(it.contact){
      g.font='500 54px Unbounded, sans-serif'; g.fillStyle="#f5f7fc"; g.fillText(it.contact.email,M,y+20);
      g.font='400 34px "JetBrains Mono", monospace'; g.fillStyle="rgba(228,233,244,.85)"; g.fillText(it.contact.phone,M,y+90);
      g.font='400 28px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(228,233,244,.6)"; g.fillText(it.body,M,y+150);
    } else {
      g.font='400 32px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(222,228,242,.86)";
      wrapText(g,it.body,W-2*M-80).slice(0,4).forEach((l,j)=>g.fillText(l,M,y+j*46));
    }
    const chips=it.tags||it.links;
    if(chips){ let x=M; const cy=H-M-44; g.font='500 24px "Hanken Grotesk", sans-serif';
      chips.forEach(t=>{ const w=g.measureText(t).width+36; if(x+w>W-M) return; g.strokeStyle=hexA(acc,0.55); g.lineWidth=2; g.strokeRect(x,cy,w,44); g.fillStyle="rgba(235,239,248,.9)"; g.fillText(t,x+18,cy+30); x+=w+12; }); }
    const t=new T.CanvasTexture(c); t.encoding=T.sRGBEncoding; t.anisotropy=maxAniso; return t;
  }

  /* Section gantries: an overhead sign on the highway before each U-turn, naming the section,
     how many stops it holds, and which way the road hairpins */
  const gantries=[];
  {
    const SW=15, SH=4.4, Y=11.4;
    const postG=new T.BoxGeometry(0.35,Y+SH/2+0.6,0.35).translate(0,(Y+SH/2+0.6)/2,0);
    GANTRIES.forEach(gt=>{
      const g=new T.Group(); placeOnRoad(g,0,0,-gt.s); scene.add(g);
      [-12.7,12.3].forEach(x=>{ const p=new T.Mesh(postG,darkMetal); p.position.x=x; g.add(p); });
      const beam=new T.Mesh(new T.BoxGeometry(25.4,0.5,0.5),darkMetal); beam.position.set(-0.2,Y+SH/2+0.35,0); g.add(beam);
      const frame=new T.Mesh(new T.BoxGeometry(SW+0.4,SH+0.4,0.25),darkMetal); frame.position.set(0,Y,-0.15); g.add(frame);
      const mat=new T.MeshBasicMaterial({color:new T.Color().setScalar(0.9)});
      const panel=new T.Mesh(new T.PlaneGeometry(SW,SH),mat); panel.position.set(0,Y,0.01); g.add(panel);
      const lampM=new T.MeshBasicMaterial({color:new T.Color().setRGB(5,4.6,4)});
      [-5,0,5].forEach(x=>{ const l=new T.Mesh(new T.BoxGeometry(0.9,0.12,0.5),lampM); l.position.set(x,Y+SH/2+0.12,0.45); g.add(l); });
      gantries.push({gt, mat, glow:0});
    });
  }
  function drawGantry({gt}){
    const sec=SECTIONS[gt.section], W=1600, H=470, c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d");
    const acc=KIND[DATA[sec.items[0]].kind];
    g.fillStyle="#06080e"; g.fillRect(0,0,W,H);
    g.strokeStyle=hexA(acc,0.9); g.lineWidth=6; g.strokeRect(18,18,W-36,H-36);
    const M=70;
    try{ g.letterSpacing="6px"; }catch(e){}
    g.font='500 30px "JetBrains Mono", monospace'; g.fillStyle=acc; g.textAlign="left"; g.fillText(`SECTION ${pad(gt.no)}  ·  ${sec.sceneName.toUpperCase()}`,M,M+46);
    try{ g.letterSpacing="0px"; }catch(e){}
    let size=150; g.font=`700 ${size}px Unbounded, sans-serif`;
    while(g.measureText(sec.title.toUpperCase()).width>W-2*M-380 && size>70){ size-=6; g.font=`700 ${size}px Unbounded, sans-serif`; }
    g.fillStyle="#f5f7fc"; g.fillText(sec.title.toUpperCase(),M,M+50+size*0.98);
    const n=sec.items.length;
    g.font='400 36px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(228,233,244,.75)";
    g.fillText(`${n} ${n>1?"stops":"stop"} in the bend  ·  ${sec.items.map(i=>DATA[i].title).join(" · ")}`.slice(0,64),M,H-M+6);
    // U-turn arrow: up the right edge, hooks over and points back down, mirrored for left turns
    const ax=W-M-150, ay=H/2+70, r=78, dir=gt.side;
    g.save(); g.translate(ax,ay); if(dir<0) g.scale(-1,1);
    g.strokeStyle=acc; g.lineWidth=26; g.lineCap="round"; g.lineJoin="round";
    g.beginPath(); g.moveTo(-r,120); g.lineTo(-r,0); g.arc(0,0,r,Math.PI,0,false); g.lineTo(r,70); g.stroke();
    g.fillStyle=acc; g.beginPath(); g.moveTo(r-46,62); g.lineTo(r+46,62); g.lineTo(r,128); g.closePath(); g.fill();
    g.restore();
    const t=new T.CanvasTexture(c); t.encoding=T.sRGBEncoding; t.anisotropy=maxAniso; return t;
  }

  /* Section billboards: a big board beside each U-turn entrance, between the buildings,
     explaining what waits inside the bend */
  const sectionBoards=[];
  {
    const SW=21, SH=11.8, LIFT=4.2;
    TURNS.forEach(t=>{
      const g=new T.Group(); placeOnRoad(g,t.side*BOARD_X,0,-(t.s0-BOARD_LEAD),t.side*Math.atan2(-1,0.5)); scene.add(g);
      const postG=new T.CylinderGeometry(0.28,0.34,LIFT+2.2,12).translate(0,(LIFT+2.2)/2-1.8,0);
      [-6.5,6.5].forEach(x=>{ const p=new T.Mesh(postG,darkMetal); p.position.set(x,0,-0.2); g.add(p); });
      const fr=new T.Mesh(new T.BoxGeometry(SW+0.7,SH+0.7,0.5),darkMetal); fr.position.set(0,LIFT+SH/2,-0.3); g.add(fr);
      const mat=new T.MeshBasicMaterial({color:new T.Color().setScalar(0.85)});
      const pnl=new T.Mesh(new T.PlaneGeometry(SW,SH),mat); pnl.position.set(0,LIFT+SH/2,0.01); g.add(pnl);
      const lip=new T.Mesh(new T.BoxGeometry(SW,0.1,0.12),new T.MeshBasicMaterial({color:new T.Color().setRGB(3,2.7,2.3)})); lip.position.set(0,LIFT-0.1,0.25); g.add(lip);
      sectionBoards.push({t, mat});
    });
  }
  function drawSectionBoard({t}){
    const sec=SECTIONS[t.section], W=1600, H=900, c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d");
    const acc=KIND[DATA[sec.items[0]].kind], M=80;
    g.fillStyle="#05070d"; g.fillRect(0,0,W,H);
    const gr=g.createRadialGradient(W*0.15,0,0,W*0.15,0,1300); gr.addColorStop(0,hexA(acc,0.24)); gr.addColorStop(1,"rgba(0,0,0,0)"); g.fillStyle=gr; g.fillRect(0,0,W,H);
    g.fillStyle="rgba(255,255,255,0.02)"; for(let y=0;y<H;y+=6) g.fillRect(0,y,W,2);
    g.fillStyle=acc; g.fillRect(M,M,180,6);
    try{ g.letterSpacing="6px"; }catch(e){}
    g.font='400 30px "JetBrains Mono", monospace'; g.fillStyle="rgba(225,232,250,.65)"; g.textAlign="left";
    g.fillText(`SECTION ${pad(t.no)} / ${pad(TURNS.length)}`,M,M+66);
    g.textAlign="right"; g.fillStyle=acc; g.fillText(`${t.side>0?"RIGHT":"LEFT"} U-TURN AHEAD`,W-M,M+66);
    try{ g.letterSpacing="0px"; }catch(e){}
    g.textAlign="left";
    let size=150; g.font=`700 ${size}px Unbounded, sans-serif`;
    while(g.measureText(sec.title).width>W-2*M && size>80){ size-=6; g.font=`700 ${size}px Unbounded, sans-serif`; }
    g.fillStyle="#f5f7fc"; g.fillText(sec.title,M,M+100+size*0.9);
    g.font='500 44px "Hanken Grotesk", sans-serif'; g.fillStyle=acc;
    g.fillText(`Inside the bend: ${sec.sceneName}`,M,M+170+size*0.9);
    let y=M+270+size*0.9;
    const rows=sec.items.slice(0,5), lh=Math.min(64,(H-M-y+40)/Math.max(1,rows.length));
    rows.forEach((idx,k)=>{ const it=DATA[idx];
      g.font='400 26px "JetBrains Mono", monospace'; g.fillStyle=hexA(KIND[it.kind],1); g.fillText(pad(idx+1),M,y+k*lh);
      g.font='500 38px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(240,243,250,.95)"; g.fillText(it.title,M+70,y+k*lh);
      const tw=g.measureText(it.title).width;
      g.font='400 32px "Hanken Grotesk", sans-serif'; g.fillStyle="rgba(210,218,235,.6)"; g.fillText(`  ·  ${it.subtitle}`,M+70+tw,y+k*lh); });
    const tex=new T.CanvasTexture(c); tex.encoding=T.sRGBEncoding; tex.anisotropy=maxAniso; return tex;
  }

  /* Post-processing: HDR bloom, then tone map, grade, vignette, grain */
  const rt=new T.WebGLRenderTarget(W0()*PR,H0()*PR,{type:T.HalfFloatType, samples:LOW?0:4});
  const composer=new T.EffectComposer(renderer,rt);
  composer.setPixelRatio(PR); composer.setSize(W0(),H0());
  composer.addPass(new T.RenderPass(scene,camera));
  const bloom=new T.UnrealBloomPass(new T.Vector2(W0(),H0()),0.2,0.55,1.05);
  { const set=bloom.setSize.bind(bloom); bloom.setSize=(w,h)=>set(Math.max(64,w*0.5),Math.max(64,h*0.5)); }   // bloom works at a quarter of the pixels
  // 8-bit glow buffers show as stepped rings in the dark sky; use the same HDR precision as the picture
  [bloom.renderTargetBright,...bloom.renderTargetsHorizontal,...bloom.renderTargetsVertical].forEach(b=>{ b.texture.type=T.HalfFloatType; b.dispose(); });
  // the stock blur is cut off at one sigma, which leaves a visible disc round every lamp; let it fade right out
  bloom.separableBlurMaterials.forEach(m=>{ m.defines.SIGMA=(m.defines.KERNEL_RADIUS*0.38).toFixed(2); m.needsUpdate=true; });
  let bloomOn=!LOW; if(bloomOn) composer.addPass(bloom);
  let degraded=LOW;
  /** Shed the expensive extras, one step per call: bloom first, then the real lights and half the rain.
      Returns false once there is nothing left to drop. */
  function degrade(){
    if(bloomOn){ bloomOn=false; composer.removePass(bloom); bloom.dispose(); return true; }
    if(!degraded){ degraded=true;
      dyn.forEach(L=>{ L.visible=false; }); dyn.length=0;
      car.remove(spot);   // the light cones carry the headlights, as on the low tier
      rainN=Math.round(RN/2); rGeo.setDrawRange(0,rainN*2);
      return true; }
    if(wet.on){ wet.off(); return true; }
    return false;
  }
  const grade=new T.ShaderPass({
    uniforms:{tDiffuse:{value:null}, uTime:{value:0}, uRes:{value:new T.Vector2(W0(),H0())}, uExp:{value:1.5}, uSpeed:{value:0}},
    vertexShader:"varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader:`uniform sampler2D tDiffuse; uniform float uTime,uExp,uSpeed; uniform vec2 uRes; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c)); }
      vec3 tap(vec2 uv,vec2 o){ return vec3(texture2D(tDiffuse,uv+o).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-o).b); }
      void main(){ vec2 d=vUv-0.5; float r=dot(d,d); vec2 o=d*r*0.003;
        vec3 c=tap(vUv,o);
        c*=uExp; c=aces(c);
        c=mix(c,c*vec3(1.03,1.0,1.06),0.6);
        c=srgb(c);
        c*=mix(1.0,0.55,smoothstep(0.12,0.62,r*1.5));
        gl_FragColor=vec4(c,1.0); }`
  });
  composer.addPass(grade);
  /* Edge smoothing (FXAA) on the finished picture, then a trace of film grain */
  const smooth=new T.ShaderPass({
    uniforms:{tDiffuse:{value:null}, uTime:{value:0}, uPx:{value:new T.Vector2(1,1)}},
    vertexShader:"varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader:`uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uPx; varying vec2 vUv;
      float L(vec3 c){ return dot(c,vec3(0.299,0.587,0.114)); }
      vec3 S(vec2 o){ return texture2D(tDiffuse,vUv+o*uPx).rgb; }
      void main(){ vec3 m=S(vec2(0.0)); float nw=L(S(vec2(-1,-1))), ne=L(S(vec2(1,-1))), sw=L(S(vec2(-1,1))), se=L(S(vec2(1,1))), lm=L(m);
        float lo=min(lm,min(min(nw,ne),min(sw,se))), hi=max(lm,max(max(nw,ne),max(sw,se))); vec3 c=m;
        if(hi-lo>max(0.03,hi*0.10)){
          vec2 d=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se)); float k=1.0/(min(abs(d.x),abs(d.y))+max((nw+ne+sw+se)*0.03125,0.0078)); d=clamp(d*k,-8.0,8.0);
          vec3 a=0.5*(S(d*(1.0/3.0-0.5))+S(d*(2.0/3.0-0.5))), b=a*0.5+0.25*(S(d*-0.5)+S(d*0.5)); float lb=L(b); c=(lb<lo||lb>hi)?a:b; }
        float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*91.0,vec2(12.9898,78.233)))*43758.5453);
        gl_FragColor=vec4(c+(n-0.5)*0.014,1.0); }`
  });
  composer.addPass(smooth);
  const pxSize=new T.Vector2();

  /* Camera choreography: a shot per catalogue stop */
  const SHOT={
    hero:{p:[5.4,1.15,-8.6], l:[0,0.75,0]},
    // the rest look ahead up the road at the overhead billboard (BB_AHEAD on, above the lanes),
    // aimed a little right of it so the board sits left of the info card
    side:{p:[-3.2,2.4,11.5], l:[3.2,5.4,-14]},
    chase:{p:[-1.0,3.4,14], l:[3.0,5.0,-14]},
    low:{p:[1.8,1.0,11], l:[2.2,6.0,-14]},
    crane:{p:[-5.5,8.5,19], l:[3,4.8,-14]}
  };
  // one camera shot per stop, for any number of stops: hero first, crane at the end, side/chase/low between
  const SEQ=Array.from({length:N},(_,i)=>i===0?"hero":i===N-1?"crane":["side","chase","low"][(i-1)%3]);
  const DRIVE_CAM={p:[0,3.3,11.5], l:[0,1.4,-16]};
  let zoneShown=-1;
  const UP=new T.Vector3(0,1,0), vA=new T.Vector3(), vB=new T.Vector3(), vC=new T.Vector3(), camPos=new T.Vector3(), camLook=new T.Vector3(), tmp=new T.Vector3();
  const sstep=(a,b,x)=>{ const t=Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t); };

  /* Input. Two ways to move:
     - autopilot: scroll, swipe, Prev/Next, the catalogue, PageUp/PageDown/Space and Home/End glide to stops
     - driving: ↑ (W) accelerates, ↓ (S) brakes then reverses, ← → (A D) steer across the lanes;
       the car keeps rolling when you let go, and the nearest billboard's card follows along */
  const LANE=2.15, LAT_MAX=5.6;
  let target=0, cur=0, vel=0, calm=false, prev=0, speed=0, accel=0, lastV=0, lastInput=performance.now(), inputOn=true, first=true;
  let manual=false, manualW=0, lat=LANE, prevLat=LANE, bumpShake=0;
  let head=0, u=0, steerS=0, odo=0;   // heading relative to the road, speed along the nose, smoothed steering, wheel travel
  let theta=0, snapCam=false;          // compass heading (0 = -z, positive turns toward +x)
  const PW=new T.Vector3(), proj={s:0,lat:0};
  /** Hand the wheel to the driver: the car keeps exactly where and how it's facing. */
  const takeWheel=()=>{ if(manual) return; manual=true; bend(lat,0,-cur,PW); theta=yawAt(cur)+head; u=vel; target=cur; };
  const keys={up:false, down:false, left:false, right:false};
  const clampT=v=>Math.min(END,Math.max(0,v));
  // any autopilot input takes the wheel back from the driver, starting from where the car is now
  const autopilot=()=>{ if(!manual) return; manual=false; target=cur; vel=u*Math.cos(head);
    // off down a side street: cut straight back to the main road rather than sliding through the city
    if(Math.abs(lat)>LAT_MAX+1){ lat=LANE; head=0; vel=0; snapCam=true; } };
  const inUi=e=>e.target && e.target.closest && e.target.closest("[data-scroll], .pedals");
  const onWheel=e=>{ if(!inputOn||inUi(e)) return; autopilot(); const k=e.deltaMode===1?16:1; target=clampT(target+e.deltaY*k*0.07); calm=false; lastInput=performance.now(); };
  let ty=null, swipeTouch=null;
  const onTS=e=>{
    if(!inputOn||inUi(e)||keys.up||keys.down||keys.left||keys.right||swipeTouch!==null) return;
    const touch=Array.from(e.changedTouches).find(t=>!t.target?.closest?.("[data-scroll], .pedals"));
    if(!touch) return;
    swipeTouch=touch.identifier; ty=touch.clientY;
  };
  const onTM=e=>{
    if(ty===null||!inputOn||swipeTouch===null) return;
    const touch=Array.from(e.changedTouches).find(t=>t.identifier===swipeTouch);
    if(!touch) return;
    if(keys.up||keys.down||keys.left||keys.right){ ty=touch.clientY; return; }
    autopilot(); const y=touch.clientY; target=clampT(target+(ty-y)*0.22); calm=false; ty=y; lastInput=performance.now();
  };
  const onTE=e=>{
    if(swipeTouch!==null&&Array.from(e.changedTouches).some(t=>t.identifier===swipeTouch)){ ty=null; swipeTouch=null; }
  };
  const goTo=(i,gentle=false)=>{ autopilot(); target=STOPS[Math.max(0,Math.min(N-1,i))]; calm=gentle; lastInput=performance.now(); };
  /** Step n stops from wherever the car is heading (not where it currently is). */
  const step=n=>{ autopilot(); const base=n>0?stopAtOrBefore(target):stopAtOrAfter(target); goTo(base+n,true); };
  const KEYMAP={ArrowUp:"up", KeyW:"up", ArrowDown:"down", KeyS:"down", ArrowLeft:"left", KeyA:"left", ArrowRight:"right", KeyD:"right"};
  const onKey=e=>{ if(!inputOn) return; const tag=(e.target&&e.target.tagName)||"";
    if(tag==="INPUT"||tag==="TEXTAREA"||(e.key===" "&&(tag==="BUTTON"||tag==="A"))) return;
    const k=KEYMAP[e.code];
    if(k){ e.preventDefault(); keys[k]=true; takeWheel(); lastInput=performance.now(); return; }
    if(e.key==="PageDown"||e.key===" "){ e.preventDefault(); step(1); }
    else if(e.key==="PageUp"){ e.preventDefault(); step(-1); }
    else if(e.key==="Home") goTo(0); else if(e.key==="End") goTo(N-1); };
  const onKeyUp=e=>{ const k=KEYMAP[e.code]; if(k) keys[k]=false; };
  const onBlur=()=>{ keys.up=keys.down=keys.left=keys.right=false; };
  addEventListener("wheel",onWheel,{passive:true});
  addEventListener("touchstart",onTS,{passive:true}); addEventListener("touchmove",onTM,{passive:true}); addEventListener("touchend",onTE); addEventListener("touchcancel",onTE);
  addEventListener("keydown",onKey); addEventListener("keyup",onKeyUp); addEventListener("blur",onBlur);

  const onResize=()=>{ const w=W0(),h=H0(); camera.aspect=w/h; camera.updateProjectionMatrix(); renderer.setSize(w,h); composer.setSize(w,h); grade.uniforms.uRes.value.set(w,h); };
  addEventListener("resize",onResize);
  let pmxT=0, pmyT=0, pmx=0, pmy=0;
  const onPM=e=>{ if(e.pointerType!=="mouse") return; pmxT=e.clientX/innerWidth*2-1; pmyT=e.clientY/innerHeight*2-1;
    ptrX=e.clientX; ptrY=e.clientY; ptrOn=e.target===renderer.domElement; };
  addEventListener("pointermove",onPM);
  /* Picking: billboards light up under the mouse and open on click or tap */
  const ray=new T.Raycaster(), ndc=new T.Vector2(); ray.far=320;
  let ptrX=0, ptrY=0, ptrOn=false, hover=-1, lastHover=0;
  const pickAt=(x,y)=>{ const r=renderer.domElement.getBoundingClientRect();
    ndc.set((x-r.left)/r.width*2-1, -((y-r.top)/r.height)*2+1); ray.setFromCamera(ndc,camera);
    const h=ray.intersectObjects(panelMeshes,false)[0]; return h?h.object.userData.stop:-1; };
  const onClick=e=>{ if(!inputOn||!opts.onPick) return; const i=pickAt(e.clientX,e.clientY); if(i>=0) opts.onPick(i); };
  renderer.domElement.addEventListener("click",onClick);
  let lastCull=0, ignite=-1, lastAct=-1, disposed=false, perfMs=16, lastTune=0, bootAt=performance.now();
  const HEMI_BASE=hemi.color.clone(), FOG_BASE=FOG.clone(), zoneCol=new T.Color(), zOut=new T.Vector3(), zCam=new T.Vector3();

  // dev-only hook for automated driving tests (stripped from production builds)
  if(import.meta.env.DEV) renderer.info.autoReset=false;
  if(import.meta.env.DEV) window.__nightDrive={ perf:()=>({calls:renderer.info.render.calls, tris:renderer.info.render.triangles, pr:renderer.getPixelRatio(), meshes:(()=>{ let n=0; scene.traverse(o=>{ if(o.isMesh||o.isPoints||o.isLine||o.isSprite) n++; }); return n; })(), ms:perfMs}), state:()=>({x:PW.x,z:PW.z,theta,cur,lat,u,manual}), fits, ok:drive.ok, links:LINKS.map(l=>({sA:l.sA,sB:l.sB,kind:l.kind,ax:l.a.x,az:l.a.z,bx:l.b.x,bz:l.b.z})),
    place:(x,z,th)=>{ takeWheel(); PW.set(x,0,z); theta=th; u=0; snapCam=true; }, bend:(x,z)=>{ const p=bend(x,0,z); return [p.x,p.z]; }, yawAt,
    board:i=>{ const v=panelMeshes[i].getWorldPosition(new T.Vector3()).project(camera), r=renderer.domElement.getBoundingClientRect(); return [r.left+(v.x+1)/2*r.width, r.top+(1-v.y)/2*r.height, v.z<1]; } };

  /* Static batching: every mesh that never moves is baked into world space and merged with the
     others that share its material, so the city, roads, lamps and signs cost a handful of draw calls.
     Anything under a group flagged userData.dyn (the car, sky, sea, animated set pieces) is left alone. */
  function batchStatic(){
    scene.updateMatrixWorld(true);
    const buckets=new Map();
    const visit=o=>{
      if(o.userData.dyn) return;
      if(o.isMesh&&!o.isInstancedMesh&&o.visible&&o.geometry&&!Array.isArray(o.material)){
        const g=o.geometry, attrs=Object.keys(g.attributes).sort().join(","), key=o.material.uuid+"|"+attrs+"|"+(g.index?"i":"n")+"|"+o.renderOrder+"|"+o.layers.mask;
        if(!buckets.has(key)) buckets.set(key,[]); buckets.get(key).push(o);
      }
      o.children.forEach(visit);
    };
    visit(scene);
    let merged=0, removed=0;
    buckets.forEach(list=>{
      if(list.length<2) return;
      const geos=list.map(o=>{ const g=o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.morphAttributes={}; return g; });
      const geo=T.BufferGeometryUtils.mergeBufferGeometries(geos,false);
      geos.forEach(g=>g.dispose());
      if(!geo) return;
      const m=new T.Mesh(geo,list[0].material); m.renderOrder=list[0].renderOrder; m.layers.mask=list[0].layers.mask; m.matrixAutoUpdate=false; scene.add(m);
      list.forEach(o=>{ o.parent.remove(o); }); merged++; removed+=list.length;
    });
    if(import.meta.env.DEV) console.info(`[night-drive] batched ${removed} static meshes into ${merged} draw calls`);
  }

  /* Loop */
  const clock=new T.Clock(); let raf=0, lastEmit=0, lastSt=null, running=true;
  let frameNo=0, slowFor=0, bench=null;
  function setPR(v){ PR=v; renderer.setPixelRatio(PR); composer.setPixelRatio(PR); const w=W0(),h=H0(); renderer.setSize(w,h); composer.setSize(w,h); }
  /* Laptops on battery often hold pages to a steady 30 fps however light the frame is. That is not
     slowness, and dropping resolution or effects gains nothing, so frame times are judged against
     `pace`: the best this machine is currently allowed. */
  const FULL=1000/60, HALF=1000/30, atHalf=ms=>Math.abs(ms-HALF)<1.5;
  let pace=FULL, capTried=false, tuning=true;
  const median=a=>{ const b=a.slice().sort((x,y)=>x-y); return b.length?b[b.length>>1]:0; };
  async function sampleFrames(ms,skip){ bench=[]; await new Promise(r=>setTimeout(r,ms)); const b=bench.slice(skip); bench=null; return median(b); }
  function frame(){
    raf=requestAnimationFrame(frame);
    if(!inputOn && (frameNo++)%6) return;
    const rawDt=clock.getDelta(), dt=Math.min(rawDt,0.05), t=clock.elapsedTime, now=performance.now();
    perfMs+=(rawDt*1000-perfMs)*0.05;
    if(bench) bench.push(rawDt*1000);
    if(tuning&&now-lastTune>1000&&now-bootAt>3000){ lastTune=now;
      if(pace>FULL&&perfMs<24){ pace=FULL; capTried=false; }   // the limit is gone (plugged in)
      let next=PR;
      if(perfMs>pace*1.44) next=Math.max(QMIN,PR*0.85); else if(perfMs<pace*1.08&&PR<QMAX) next=Math.min(QMAX,PR*1.08);
      // resolution went all the way down and it is still exactly 30 fps: a limit, not load. If that is
      // wrong, frames go past the new pace and resolution comes down again; it is only tried once.
      if(PR<=QMIN+0.01&&QMAX>QMIN&&!capTried&&pace===FULL&&atHalf(perfMs)){ capTried=true; pace=HALF; next=QMAX; }
      if(Math.abs(next-PR)>0.02) setPR(next);
      // already at the lowest resolution and still slow: shed bloom, then the lamp lights, for good
      slowFor = PR<=QMIN+0.01 && perfMs>pace*1.56 ? slowFor+1 : 0;
      if(slowFor>=3&&!opts.forced){ slowFor=0;
        if(degrade()&&import.meta.env.DEV) console.info("[night-drive] still slow, dropped a feature"); } }
    const prevTheta=theta;
    if(manual){
      /* Driving in the open: the car has a world position (PW) and compass heading (theta), so it
         goes exactly where it's pointed. Bends, U-turns and junctions are all steered by hand.
         It can only go where there's carriageway; kerbs, buildings and the sea stop it. */
      const ACC=7, BRAKE=26, REV=4, VF=28, VR=6;   // top speed ~100 km/h, reverse ~22 km/h
      if(keys.up) u+=(u<0?BRAKE:ACC*(1-0.65*Math.max(0,u)/VF))*dt;
      if(keys.down) u-=(u>0?BRAKE:REV)*dt;
      if(!keys.up&&!keys.down){ u*=Math.exp(-dt*0.22); if(Math.abs(u)<0.4) u*=Math.exp(-dt*4); }
      u=Math.max(-VR,Math.min(VF,u));
      steerS+=((keys.right?1:0)-(keys.left?1:0)-steerS)*(1-Math.exp(-dt*8));
      // turning circle is about 3 units at low speed (a U-turn fits across the road), wider at speed
      const rate=2.3*Math.min(1,Math.abs(u)/7)/(1+Math.max(0,Math.abs(u)-12)/22);
      const nt=theta+steerS*rate*Math.sign(u)*dt;
      if(fits(PW.x,PW.z,nt)) theta=nt;   // don't swing the nose into a wall
      const nx=PW.x+Math.sin(theta)*u*dt, nz=PW.z-Math.cos(theta)*u*dt;
      if(fits(nx,nz,theta)){ PW.x=nx; PW.z=nz; }
      else if(fits(nx,PW.z,theta)){ PW.x=nx; u*=Math.exp(-dt*3); }      // scrape along it
      else if(fits(PW.x,nz,theta)){ PW.z=nz; u*=Math.exp(-dt*3); }
      else { if(Math.abs(u)>5) bumpShake=Math.max(bumpShake,Math.min(1,Math.abs(u)/22)); u*=-0.15; }
      odo+=u*dt;
      // where that is along the main road, for the cards, progress bar and section titles
      project(PW.x,PW.z,proj); cur=proj.s; lat=proj.lat;
      head=Math.atan2(Math.sin(theta-yawAt(cur)),Math.cos(theta-yawAt(cur)));
      vel=u*Math.cos(head); target=cur;
    } else {
      if(now-lastInput>650){ const ns=STOPS[nearestStop(target)]; target+=(ns-target)*(1-Math.exp(-dt*3)); }
      // critically damped spring: eases out of rest and settles into each stop without overshoot
      // long roads: far jumps speed up so any jump takes about the same time
      const W=calm?1.1:1.4, VMAX=calm?24:Math.max(45,Math.min(200,Math.abs(target-cur)/4)); vel+=(W*W*(target-cur)-2*W*vel)*dt; vel=Math.max(-VMAX,Math.min(VMAX,vel)); cur+=vel*dt;
      if(Math.abs(target-cur)<0.02&&Math.abs(vel)<0.05){ cur=target; vel=0; }
      lat+=(LANE-lat)*(1-Math.exp(-dt*1.4));   // autopilot drifts back into its lane
      // if the driver left the car turned round, swing it back to face along the road
      head=Math.atan2(Math.sin(head),Math.cos(head)); head*=Math.exp(-dt*2.2); steerS*=Math.exp(-dt*6);
      u=vel; odo+=vel*dt;
    }
    manualW+=((manual?1:0)-manualW)*(1-Math.exp(-dt*1.6));
    const v=(cur-prev)/Math.max(dt,1e-4); prev=cur;
    const lv=(lat-prevLat)/Math.max(dt,1e-4); prevLat=lat;
    const vm=manual?u:v;   // speed along the car's own nose (negative = reversing)
    if(!manual) theta=yawAt(cur)+head;   // keep the compass heading in step while autopilot drives
    const headRate=Math.atan2(Math.sin(theta-prevTheta),Math.cos(theta-prevTheta))/Math.max(dt,1e-4);
    speed+=(Math.abs(vm)-speed)*(1-Math.exp(-dt*4));
    accel+=(((vm-lastV)/Math.max(dt,1e-4))-accel)*(1-Math.exp(-dt*3)); lastV=vm;

    // road-space position of the car, then bent onto the winding road
    const cz=-cur, cx=lat+Math.sin(cur*0.021)*0.22*(1-manualW), yaw=yawAt(cur), kappa=curveAt(cur);
    const drift=Math.atan2(lv,Math.abs(v)+3)*Math.sign(v||1)*(1-manualW);   // autopilot lane changes
    if(manual){ car.position.set(PW.x,0,PW.z); car.rotation.y=Math.PI/2-theta; }
    else { bend(cx,0,cz,car.position); car.rotation.y=Math.PI/2-yaw-head-drift+Math.cos(cur*0.021)*0.004*Math.min(speed,30); }
    body.rotation.z=Math.max(-0.035,Math.min(0.035,accel*0.0011));
    body.rotation.x=Math.max(-0.05,Math.min(0.05,-(v*v*kappa+vm*headRate)*0.0011));
    body.position.y=Math.sin(t*9)*0.004*Math.min(speed/20,1);
    const steer=Math.max(-0.5,Math.min(0.5,(kappa*40*Math.cos(head)+drift*3)*(1-manualW)+steerS*0.5));
    wheels.forEach((w,q)=>{ w.rotation.z=-odo/0.37; if(q<2) w.rotation.y=-steer; });
    if(modelWheels) modelWheels.forEach((w,q)=>{ w.rotation.x=-odo/0.36; if(q<2) w.rotation.y=-steer; });

    const i=stopAtOrBefore(cur,0), j=Math.min(N-1,i+1), f=j>i?Math.min(1,Math.max(0,(cur-STOPS[i])/(STOPS[j]-STOPS[i]))):0, b=sstep(0.22,0.88,f);
    const A=SHOT[SEQ[i]], B=SHOT[SEQ[j]];
    const portrait=camera.aspect<0.9, k=portrait?1.45:1;
    // camera offsets are authored relative to the road, so turn them with the road's heading;
    // while the user drives, every stop's shot blends into a chase cam that follows the car's own nose
    const camYaw=yaw+head*manualW;
    vA.fromArray(A.p).lerp(vB.fromArray(B.p),b).lerp(vC.fromArray(DRIVE_CAM.p),manualW).multiplyScalar(k); vA.y/=k; vA.y*=portrait?1.25:1;
    const desired=tmp.copy(vA).applyAxisAngle(UP,-camYaw).add(car.position);
    vA.fromArray(A.l).lerp(vB.fromArray(B.l),b).lerp(vC.fromArray(DRIVE_CAM.l),manualW);
    if(portrait) vA.x-=3.5*(1-manualW);  // keep the roadside billboard in frame on narrow screens
    vA.applyAxisAngle(UP,-camYaw);
    const look=vB.copy(car.position).add(vA);
    // inside a U-turn zone, rise to the outside of the bend and frame the set piece with the car still in shot
    let zw=0, zi=-1;
    const onMain=1-sstep(12,30,Math.abs(lat));   // set pieces belong to the main road, not the side streets
    ZONES.forEach((z,q)=>{ const w=sstep(z.from-45,z.from,cur)*(1-sstep(z.to,z.to+45,cur))*onMain; if(w>zw){ zw=w; zi=q; } });
    // settled at a stop, the billboard overhead takes the shot back from the set piece
    const atStop=manual?0:1-sstep(3,18,Math.abs(cur-STOPS[nearestStop(cur)]));
    if(zi>=0){ const Z=ZONES[zi], w=zw*Z.pull*(1-0.65*manualW)*(1-atStop);
      zOut.copy(car.position).sub(Z.centre); zOut.y=0; zOut.normalize();
      vC.set(Math.sin(yaw),0,-Math.cos(yaw));   // road forward
      zCam.copy(car.position).addScaledVector(zOut,19).addScaledVector(vC,-12).addScaledVector(UP,8.5);
      desired.lerp(zCam,w); look.lerp(vC.copy(car.position).lerp(Z.focus,0.32),w); }
    if(zw>0.6) zoneShown=zi; else if(zw<0.3) zoneShown=-1;
    if(snapCam){ camPos.copy(desired); camLook.copy(look); snapCam=false; }
    if(first){ camPos.copy(desired).add(new T.Vector3(7,2.5,-12)); camLook.copy(look); first=false; }
    const lam=reduce?6:2.3;
    camPos.lerp(desired,1-Math.exp(-dt*lam)); camLook.lerp(look,1-Math.exp(-dt*(lam+0.6)));
    bumpShake*=Math.exp(-dt*3);
    const shake=reduce?0:0.035*(1+Math.min(speed,60)/30)+bumpShake*0.5;
    camera.position.set(camPos.x+Math.sin(t*1.3)*shake, camPos.y+Math.sin(t*1.7+1)*shake*0.7, camPos.z+Math.sin(t*0.9+2)*shake);
    camera.lookAt(camLook);
    if(!reduce){
      pmx+=(pmxT-pmx)*(1-Math.exp(-dt*2)); pmy+=(pmyT-pmy)*(1-Math.exp(-dt*2));
      camera.translateX(pmx*0.55); camera.translateY(-pmy*0.32); camera.lookAt(camLook);
    }
    const fov=(portrait?58:40)+Math.min(speed*3.6/40,6);
    if(Math.abs(camera.fov-fov)>0.01){ camera.fov+=(fov-camera.fov)*(1-Math.exp(-dt*3)); camera.updateProjectionMatrix(); }

    skyGroup.position.copy(camera.position);
    farGroup.position.set(camera.position.x,0,camera.position.z);
    sea.position.set(camera.position.x,-1.4,camera.position.z);
    seaMat.uniforms.uTime.value=t;
    grade.uniforms.uTime.value=t; smooth.uniforms.uTime.value=t; skyMat.uniforms.uT.value=t;
    renderer.getDrawingBufferSize(pxSize); smooth.uniforms.uPx.value.set(1/pxSize.x,1/pxSize.y);
    if(now-lastCull>200||snapCam){ lastCull=now; city.cull(camera.position); }

    // the two working street lamps nearest the car get real lights (no allocations per frame)
    { const ka=Math.round((60-cz)/LAMP_GAP); let b0=null, b1=null, d0=1e9, d1=1e9;
      for(let q=ka*2-2;q<=ka*2+3;q++){ const n=lamps[q]; if(!n||n[2]) continue; const d=Math.abs(n[1]-cz-4);
        if(d<d0){ b1=b0; d1=d0; b0=n; d0=d; } else if(d<d1){ b1=n; d1=d; } }
      for(let q=0;q<dyn.length;q++){ const n=q===0?b0:b1, L=dyn[q]; if(n){ bend(n[0]*5.2,7.9,n[1],L.position); L.visible=true; } else L.visible=false; } }

    if(now-lastHover>90){ lastHover=now; const h=ptrOn&&inputOn?pickAt(ptrX,ptrY):-1;
      if(h!==hover){ hover=h; renderer.domElement.style.cursor=h>=0?"pointer":""; } }
    const act=nearestStop(cur);
    if(act!==lastAct && panels[act]){ panels[act].flick=0.75; panels[act].sweep.value=-0.4; lastAct=act; }
    panels.forEach((p,q)=>{
      const g=q===act||q===hover?1:0; p.glow+=(g-p.glow)*(1-Math.exp(-dt*3));
      let k=1;
      if(p.flick>0){ p.flick-=dt; k=Math.random()<0.45?0.18:1; }
      p.mat.color.setScalar((0.58+p.glow*0.36)*k);
      p.lip.color.setScalar(1.5*k*(0.4+p.glow*0.6));
      if(p.sweep.value<1.7) p.sweep.value+=dt*0.9; else if(q===act) p.sweep.value=-2.2;
    });

    /* Ignition: headlights stutter on once the loader clears */
    if(ignite<0) ignite=t+1.1;
    const it=t-ignite, ig=it<0?0:it>0.7?1:(Math.random()<0.5?0.15:0.6+it*0.5);
    hlM.color.setRGB(7*ig,7.5*ig,8.5*ig); spot.intensity=5*ig; coneMat.uniforms.uI.value=ig;

    /* Brake lights flare when slowing, reverse lights when backing up */
    const brake=Math.max(manual&&keys.down&&u>0.5?1:0, speed>1.5?Math.min(1,Math.max(0,-accel*Math.sign(vm)/35)):0);
    tlM.color.setRGB(9+brake*22,0.35+brake*0.9,0.25+brake*0.5); red.material.color.setRGB(0.5+brake*1.4,0.05+brake*0.08,0.03+brake*0.05);
    const rev=Math.min(1,Math.max(0,-vm/8)); revM.color.setRGB(0.04+rev*8,0.04+rev*8,0.045+rev*9);

    const hit=updateTraffic(dt,cz,cx);
    if(hit && manual){ u=-Math.sign(u||1)*Math.max(4,Math.abs(u)*0.35); bumpShake=1;
      const push=Math.sign(lat-hit.x||1)*0.8, h=yawAt(cur), px=PW.x+Math.cos(h)*push, pz=PW.z+Math.sin(h)*push; if(fits(px,pz,theta)){ PW.x=px; PW.z=pz; } }
    updateRain(dt,camera.position);
    updateFireworks(dt,t,cz,cur>END-45);
    lhBeams.rotation.y=t*0.55;
    { const bd=tmpM.set(Math.cos(-t*0.55),0,Math.sin(-t*0.55)); const tc=vA.copy(camera.position).sub(LH); tc.y=0; tc.normalize();
      const f=Math.pow(Math.max(Math.max(bd.dot(tc),-bd.dot(tc)),0),140); lhFlare.scale.setScalar(10+f*32); }
    boatSeed.forEach((b,q)=>{ b.z+=b.v*dt; boatPos[q*3]=b.x; boatPos[q*3+1]=0.6+Math.sin(t*1.3+b.ph)*0.35; boatPos[q*3+2]=b.z; });
    boatGeo.attributes.position.needsUpdate=true;
    { const a=t*0.018+1.2; plane.position.set(Math.cos(a)*950, 170+Math.sin(t*0.05)*20, Math.sin(a)*950);
      beaconR.visible=(t%1.4)<0.18; const s=t%1.1; beaconW.visible=s<0.05||(s>0.12&&s<0.17); }
    /* Zones: each set piece tints the fog and horizon as you drive into it */
    zoneCol.copy(FOG_BASE); if(zi>=0) zoneCol.lerp(ZONES[zi].fog,zw);
    hemi.color.copy(HEMI_BASE); if(zi>=0&&ZONES[zi].light) hemi.color.lerp(ZONES[zi].light,zw*0.6);   // the street's own colour falls on the car
    FOG.copy(zoneCol); scene.fog.color.copy(zoneCol); skyMat.uniforms.uHor.value.copy(zoneCol);
    for(let q=0;q<sceneUpdates.length;q++){ const su=sceneUpdates[q]; if(su.at.distanceToSquared(camera.position)<450*450) su.fn(t,dt,cur); }
    grade.uniforms.uSpeed.value+=(Math.min(1,speed/75)-grade.uniforms.uSpeed.value)*(1-Math.exp(-dt*4));

    if(import.meta.env.DEV) renderer.info.reset();
    pxSize.set(renderer.domElement.width,renderer.domElement.height); wet.render(t,{w:pxSize.x,h:pxSize.y});
    composer.render();
    if(now-lastEmit>90){ lastEmit=now; const st={dist:Math.round(cur*10)/10, active:Math.min(N-1,Math.max(0,act)), speed:Math.round(speed*36)/10, dir:vm>0.5?1:vm<-0.5?-1:0, zone:zoneShown>=0?ZONES[zoneShown].name:null, zoneScene:zoneShown>=0?ZONES[zoneShown].scene:null, zoneNo:zoneShown>=0?ZONES[zoneShown].no:0, manual, bump:bumpShake>0.5, carX:Math.round(car.position.x*20)/20, carZ:Math.round(car.position.z*20)/20, carH:Math.round(theta*500)/500};
      // only hand React a new object when something it shows has changed (parked or idle = no re-render)
      if(!lastSt||Object.keys(st).some(k=>st[k]!==lastSt[k])){ lastSt=st; onState(st); } }
  }

  /* Boot: wait for fonts, paint billboards, start */
  (async()=>{
    onProgress(0.2);
    const fonts=['700 100px Unbounded','500 50px Unbounded','400 30px "Hanken Grotesk"','500 30px "Hanken Grotesk"','400 24px "JetBrains Mono"'];
    try{ await Promise.race([Promise.all(fonts.map(f=>document.fonts.load(f))), new Promise(r=>setTimeout(r,3500))]); }catch(e){}
    onProgress(0.55);
    for(let i=0;i<N;i++){ panels[i].mat.map=drawPanel(DATA[i],i); panels[i].mat.needsUpdate=true; onProgress(0.55+0.3*(i+1)/N); await new Promise(r=>setTimeout(r,0)); }
    gantries.forEach(gy=>{ gy.mat.map=drawGantry(gy); gy.mat.needsUpdate=true; });
    sectionBoards.forEach(sb=>{ sb.mat.map=drawSectionBoard(sb); sb.mat.needsUpdate=true; });
    await carReady;
    onProgress(0.95);
    if(disposed) return;
    batchStatic();
    renderer.compile(scene,camera);
    frame();
    /* Boot benchmark: about a second of real frames behind the loader. GPU names can be hidden or
       misleading, so a machine that can't hold ~35 fps sheds the extras now, while the loader still
       hides the shader rebuild. A visitor who chose High keeps it. */
    if(!degraded&&!opts.forced){
      tuning=false;
      let med=await sampleFrames(1200,5);
      if(disposed) return;
      if(atHalf(med)){   // 30 fps: too much work, or a limit? Draw a tiny picture for a moment and see if it speeds up
        const full=PR; setPR(0.25); const tiny=await sampleFrames(600,4); if(disposed) return; setPR(full);
        if(import.meta.env.DEV) console.info(`[night-drive] 30 fps at boot; tiny picture ${tiny.toFixed(1)} ms`);
        if(atHalf(tiny)){ pace=HALF; capTried=true; med=await sampleFrames(600,4); if(disposed) return; if(atHalf(med)) med=FULL; }
      }
      tuning=true; lastTune=performance.now(); perfMs=pace;
      if(opts.onTooSlow&&med>22){
        if(import.meta.env.DEV) console.info(`[night-drive] trial ${med.toFixed(1)} ms, rebuilding light`);
        opts.onTooSlow(); return; }
      if(med>28){ degrade(); degrade(); renderer.compile(scene,camera); perfMs=pace; lastTune=performance.now();
        if(import.meta.env.DEV) console.info(`[night-drive] boot benchmark ${med.toFixed(1)} ms, running light`); }
    }
    onProgress(1);
    setTimeout(()=>onReady(degraded?"low":"high"),350);
  })();

  return {
    goTo, step, setInput:v=>{ inputOn=v; }, get tier(){ return degraded?"low":"high"; },
    /** The road network for the minimap: main road polyline, cross roads, stops (world x/z). */
    map:(()=>{ const road=[]; for(let s=ROAD_S0;s<=ROAD_S1;s+=6) road.push([sample(pathX,s),sample(pathZ,s)]);
      return { road, links:LINKS.map(l=>[l.a.x,l.a.z,l.b.x,l.b.z,l.kind]), stops:STOPS.map((s,i)=>{ const p=bend(0,0,-s-BB_AHEAD); return [p.x,p.z]; }),
        bounds:[drive.x0,drive.z0,drive.x0+drive.W*DRIVE_RES,drive.z0+drive.H*DRIVE_RES] }; })(),
    /** On-screen pedals: press("up"|"down"|"left"|"right", isDown) */
    press:(k,down)=>{ if(!(k in keys)) return; keys[k]=down; if(down) takeWheel(); lastInput=performance.now(); },
    dispose(){ disposed=true; cancelAnimationFrame(raf); removeEventListener("pointermove",onPM); renderer.domElement.removeEventListener("click",onClick); removeEventListener("wheel",onWheel); removeEventListener("touchstart",onTS); removeEventListener("touchmove",onTM); removeEventListener("touchend",onTE); removeEventListener("touchcancel",onTE); removeEventListener("keydown",onKey); removeEventListener("keyup",onKeyUp); removeEventListener("blur",onBlur); removeEventListener("resize",onResize); wet.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); }
  };
}
