/* The city: buildings with real-looking facades (rooms behind the glass, floor slabs, shopfronts),
   the bits that break up their outline (balconies, parapets, water tanks, awnings) and shop signs.
   Everything is instanced in chunks, so parts of the city hidden by the night haze cost nothing. */
import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, sRGBEncoding } from "three";
import { mergeBufferGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const STYLE = { home: 0, office: 1, glass: 2 };
const GROUND = 4.2;   // height of the shop floor

/** How the night lights a plain surface: cool sky from above, warm street light from below, a little moon. */
const STREET_LIGHT = `
  vec3 street(vec3 alb, vec3 N, float y){
    return alb*(vec3(0.030,0.038,0.062)*(0.65+0.35*N.y)+vec3(1.0,0.56,0.25)*0.34*exp(-max(y,0.0)/6.5)*(0.75-0.25*N.y)+vec3(0.030,0.036,0.055)*max(dot(N,normalize(vec3(-0.62,0.35,-0.76))),0.0)); }
  float hash(vec2 p){ p=fract(p*vec2(0.1031,0.1030)+0.137); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  vec3 haze(vec3 c, vec3 w, vec3 fog, float d){ float l=length(w-cameraPosition); return mix(c,fog,clamp(1.0-exp(-l*l*d*d),0.0,1.0)); }`;

export function createCity(scene, { FOG, FOG_D, LOW, maxAniso }) {
  const chunks = [], fogU = { uFog: { value: FOG }, uFogD: { value: FOG_D } };
  const Lc = (h) => new Color(h).convertSRGBToLinear();

  /** Instance a geometry at many matrices, split into map cells that switch off beyond the haze. */
  function scatter(geo, mat, mats, { colors = null, attrs = null, cell = 150, reach = 430 } = {}) {
    const by = new Map();
    mats.forEach((m, i) => { const k = Math.floor(m.elements[12] / cell) + "," + Math.floor(m.elements[14] / cell); if (!by.has(k)) by.set(k, []); by.get(k).push(i); });
    by.forEach((ids) => {
      const g = attrs ? geo.clone() : geo, im = new InstancedMesh(g, mat, ids.length), c = new Vector3();
      ids.forEach((id, q) => { im.setMatrixAt(q, mats[id]); if (colors) im.setColorAt(q, colors[id]); c.x += mats[id].elements[12] / ids.length; c.z += mats[id].elements[14] / ids.length; });
      if (attrs) { const a = new Float32Array(ids.length * 4); ids.forEach((id, q) => a.set(attrs[id], q * 4)); g.setAttribute("aI", new InstancedBufferAttribute(a, 4)); }
      scene.add(im); chunks.push({ im, c, reach });
    });
  }
  function cull(p) { chunks.forEach((k) => { k.im.visible = Math.hypot(k.c.x - p.x, k.c.z - p.z) < k.reach; }); }

  /* Plain surfaces (balconies, roofs, awnings, stone): cheap shading that matches the facades */
  const solid = new ShaderMaterial({
    uniforms: fogU, side: DoubleSide,
    vertexShader: `varying vec3 vW,vN,vC; void main(){ mat4 m=modelMatrix; vC=vec3(1.0);
      #ifdef USE_INSTANCING
        m=m*instanceMatrix;
      #endif
      #ifdef USE_INSTANCING_COLOR
        vC=instanceColor;
      #endif
      #ifdef USE_COLOR
        vC*=color;
      #endif
      vec4 w=m*vec4(position,1.0); vW=w.xyz; vN=normalize(mat3(m)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uFog; uniform float uFogD; varying vec3 vW,vN,vC; ${STREET_LIGHT}
      void main(){ gl_FragColor=vec4(haze(street(vC,normalize(vN),vW.y),vW,uFog,uFogD),1.0); }`,
  });

  const solidV = solid.clone(); solidV.uniforms = fogU; solidV.vertexColors = true;   // for merged pieces that carry their own colours

  const facade = new ShaderMaterial({
    uniforms: fogU, defines: LOW ? {} : { ROOMS: 1 }, extensions: { derivatives: true },
    vertexShader: `attribute vec4 aI; varying vec3 vW,vN,vL,vV,vS,vNw; varying vec4 vI;
      void main(){ vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.0); vW=w.xyz; vN=normal; vL=position*s; vS=s; vI=aI;
        vec3 d=w.xyz-cameraPosition; vec3 ax=instanceMatrix[0].xyz/s.x, az=instanceMatrix[2].xyz/s.z;
        vV=vec3(dot(d,ax),d.y,dot(d,az)); vNw=ax*normal.x+vec3(0.0,normal.y,0.0)+az*normal.z;
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uFog; uniform float uFogD; varying vec3 vW,vN,vL,vV,vS,vNw; varying vec4 vI; ${STREET_LIGHT}
      // look through a window into a box-shaped room; p = where the ray enters (metres), size = room, dir = view ray (z inward)
      vec3 room(vec2 p, vec3 size, vec3 dir, float id, vec3 lamp){
        dir.z=max(dir.z,0.05);
        float tx=(dir.x>0.0?size.x-p.x:-p.x)/(abs(dir.x)<1e-3?1e-3:dir.x), ty=(dir.y>0.0?size.y-p.y:-p.y)/(abs(dir.y)<1e-3?1e-3:dir.y), tz=size.z/dir.z;
        float t=min(tz,min(tx,ty)); vec3 h=vec3(p,0.0)+dir*t; float dep=h.z/size.z;
        vec3 wall=mix(vec3(0.72,0.62,0.50),vec3(0.55,0.62,0.68),step(0.6,fract(id*7.3)));
        vec3 c=wall*(0.55+0.45*h.y/size.y);
        if(t==ty) c=dir.y>0.0?vec3(0.85)+2.2*smoothstep(0.9,0.2,length(vec2(h.x-size.x*0.5,h.z-size.z*0.5))):vec3(0.24,0.17,0.12);
        else if(t==tz){ float fx=h.x/size.x; float top=0.25+0.45*fract(id*13.7+floor(fx*3.0)*0.37); if(h.y/size.y<top) c*=0.28+0.3*fract(id*3.1+floor(fx*3.0)*0.61);   // furniture and shelves
          c*=1.15-0.6*abs(fx-0.5); }
        return c*lamp*(1.0-0.45*dep); }
      void main(){
        vec3 N=normalize(vNw); float seed=vI.y, y=vL.y; vec3 col;
        float r1=fract(seed*7.13), r2=fract(seed*13.7);
        vec3 stone=r1<0.45?vec3(0.42,0.35,0.26):r1<0.75?vec3(0.46,0.45,0.43):vec3(0.28,0.27,0.27);
        if(abs(vN.y)>0.5) col=street(vec3(0.10,0.10,0.11),N,y);
        else {
          bool xf=abs(vN.x)>0.5; float len=xf?vS.z:vS.x, a=(xf?vL.z:vL.x)+len*0.5;
          vec3 dir=normalize(vec3(xf?vV.z:vV.x, vV.y, -(xf?vV.x*vN.x:vV.z*vN.z)));
          float grazing=1.0-clamp(dir.z,0.0,1.0);
          bool shop=vI.z>0.5&&y<${GROUND.toFixed(1)};
          float st=vI.x, cw=shop?4.4:st<0.5?3.1:st<1.5?2.5:1.7, ch=shop?${GROUND.toFixed(1)}:st<0.5?3.1:3.5;
          float nx=max(1.0,floor(len/cw+0.5)); cw=len/nx;
          float base=vI.z>0.5&&!shop?${GROUND.toFixed(1)}:0.0; vec2 q=vec2(a/cw,(y-base)/ch), c=floor(q), f=fract(q), e=vec2(fwidth(a)/cw,fwidth(y)/ch);
          float fuzzy=clamp(max(e.x,e.y)*2.2-0.45,0.0,1.0);          // windows smaller than a couple of pixels: use their average
          float face=(vN.x+vN.z*2.0)*3.0, id=hash(c+seed*91.0+face);
          vec4 wr=shop?vec4(0.05,0.95,0.10,0.70):st<0.5?vec4(0.22,0.78,0.26,0.80):st<1.5?vec4(0.06,0.94,0.30,0.84):vec4(0.03,0.97,0.05,0.95);
          vec2 lo=smoothstep(wr.xz-e,wr.xz+e,f), hi=1.0-smoothstep(wr.yw-e,wr.yw+e,f); float win=lo.x*lo.y*hi.x*hi.y;
          float area=(wr.y-wr.x)*(wr.w-wr.z);
          // wall: stone or render, slab lines, streaks of dirt, light from the street
          vec3 alb=st>1.5?vec3(0.05,0.055,0.065):stone; alb*=0.8+0.3*hash(floor(vec2(a*0.7,seed*40.0)))*smoothstep(0.0,1.0,f.y+0.3);
          if(st<1.5) alb*=1.0+0.35*smoothstep(0.93,0.95,f.y)*(1.0-fuzzy);
          col=street(alb,N,y);
          // glass
          float busy=st<0.5?0.40:st<1.5?0.30:0.34; float rowOn=st>0.5?step(0.45,hash(vec2(c.y,seed*17.0))):1.0;
          float lit=step(1.0-busy,id)*max(rowOn,step(0.93,id));
          vec3 lamp=st<0.5?mix(vec3(1.0,0.62,0.30),vec3(1.0,0.80,0.55),fract(id*31.0)):mix(vec3(0.95,0.90,0.80),vec3(0.70,0.85,1.0),r2);
          lamp*=0.22+0.75*fract(id*57.0); vec3 g=vec3(0.010,0.014,0.024)+vec3(0.030,0.040,0.075)*pow(grazing,3.0)*(0.5+0.5*N.y+0.5)+vec3(0.10,0.05,0.02)*exp(-y/5.0);
          if(shop){ lit=step(0.22,id); lamp=mix(vec3(1.0,0.74,0.42),vec3(0.85,0.95,1.0),step(0.72,fract(id*9.0)))*(0.45+0.5*fract(id*23.0)); }
          vec3 inside=lamp*0.55;
          #ifdef ROOMS
            if(fuzzy<1.0&&lit>0.5){ vec2 p=f*vec2(cw,ch); vec3 rm=room(p,vec3(cw,ch,shop?6.0:4.2),dir,id,lamp);
              if(!shop&&fract(id*71.0)<0.38){ float fold=0.8+0.2*sin(p.x*22.0+id*9.0); if(fract(id*5.0)<0.5||abs(f.x-0.5)>0.15) rm=lamp*0.42*fold; }   // curtains
              if(shop){ // window display: stocked shelves behind, silhouettes of goods in front
                vec2 sh=vec2(p.x*2.6-dir.x/dir.z*2.2,p.y*2.2-dir.y/dir.z*1.8); float it=hash(floor(sh)+id*50.0), b=fract(sh.y);
                if(p.y<2.7) rm=mix(rm,lamp*mix(vec3(0.75,0.35,0.22),vec3(0.25,0.42,0.50),it)*(0.25+0.7*hash(floor(sh)+9.0)),step(0.12,b)*step(b,0.35+0.5*it)*step(0.1,fract(sh.x))*0.85);
                float d=p.x*1.15+id*7.0, hb=0.55+0.95*hash(vec2(floor(d),id*31.0)); rm*=1.0-0.78*step(p.y,hb)*step(abs(fract(d)-0.5),0.16+0.2*hash(vec2(floor(d),id*3.0))); }
              inside=mix(rm,inside,fuzzy); }
          #endif
          if(shop&&lit<0.5) g=street(vec3(0.30,0.31,0.33),N,1.0)*(0.75+0.25*step(0.5,fract(y*7.0)));   // roller shutter
          vec3 pane=mix(g,inside+g*0.6,lit);
          // frames
          float fr=shop?0.5:st<0.5?0.5:-1.0; float mull=fr>0.0?1.0-smoothstep(0.012+e.x,0.012+e.x*2.0,abs(f.x-fr)):0.0; pane*=1.0-0.85*mull*(1.0-fuzzy);
          float avg=shop?0.7:busy*(st>0.5?0.55:1.0);
          vec3 far=mix(col,mix(g,lamp*0.55/(0.22+0.75*fract(id*57.0))*0.55,avg),area);
          col=mix(mix(col,pane,win),far,fuzzy*0.8);
          if(st>1.5&&y>vS.y-1.0) col+=mix(vec3(0.55,0.75,1.0),vec3(1.0,0.72,0.40),step(0.5,r1))*0.8*step(0.35,r2);   // lit crown on glass towers
        }
        gl_FragColor=vec4(haze(col,vW,uFog,uFogD),1.0); }`,
  });

  /* Shop signs: everyday words, no real businesses */
  const SIGNS = [["CAFÉ CORNICHE", "#2a1408", "#ffd9a0"], ["صيدلية  PHARMACY", "#04331c", "#c8ffe0"], ["BOULANGERIE", "#5a2508", "#ffe6c0"], ["مخبز وحلويات", "#651414", "#fff0d8"], ["BOOKS & PAPER", "#10233f", "#dfeaff"], ["MINI MARKET", "#0e3a5a", "#ffffff"], ["مطعم البحر", "#0b3038", "#bff4ff"], ["OPTIQUE", "#efece6", "#1b1b1d"], ["JUICE BAR", "#8a3c05", "#fff3c9"], ["TAILOR", "#1c1a1a", "#e9c98a"], ["مناقيش  MANAKISH", "#7a1a10", "#ffe9b0"], ["FLOWERS", "#33102a", "#ffd0ea"], ["ELECTRONICS", "#f0f2f5", "#10336b"], ["حلاق  BARBER", "#17181c", "#ff9a8a"], ["GALERIE", "#e9e4d8", "#2b2b2b"], ["PATISSERIE", "#3b0f1c", "#ffd8d8"]];
  const BLADES = [["HOTEL", "#ff4a5c"], ["CAFÉ", "#ffb060"], ["CINEMA", "#ff5fc0"], ["BAR", "#57d8ff"], ["PIZZA", "#ff7a3a"], ["MUSIC", "#a98bff"], ["OPEN", "#6dffb0"], ["GRILL", "#ffd257"]];
  const signTex = (w, h, paint) => { const c = document.createElement("canvas"); c.width = w; c.height = h; paint(c.getContext("2d")); const t = new CanvasTexture(c); t.encoding = sRGBEncoding; t.anisotropy = maxAniso; return t; };
  const signMat = new MeshBasicMaterial({ color: new Color().setScalar(0.95), map: signTex(1024, 1024, (g) => SIGNS.forEach(([s, bg, fg], i) => {
    const x = (i % 2) * 512, y = (i >> 1) * 128; const gr = g.createLinearGradient(0, y, 0, y + 128); gr.addColorStop(0, bg); gr.addColorStop(1, bg); g.fillStyle = gr; g.fillRect(x, y, 512, 128);
    g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(x, y, 512, 8); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = fg;
    let z = 66; do { g.font = `600 ${z}px "Hanken Grotesk","Segoe UI",Tahoma,sans-serif`; z -= 3; } while (g.measureText(s).width > 460); g.fillText(s, x + 256, y + 68); })) });
  const bladeMat = new MeshBasicMaterial({ color: new Color().setScalar(1.7), side: DoubleSide, map: signTex(1024, 512, (g) => BLADES.forEach(([s, col], i) => {
    const x = i * 128; g.fillStyle = "#08090c"; g.fillRect(x, 0, 128, 512); g.strokeStyle = col; g.lineWidth = 5; g.strokeRect(x + 12, 12, 104, 488);
    g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle"; const st = Math.min(92, 460 / s.length); g.font = `600 ${Math.min(78, st * 0.9)}px "Hanken Grotesk","Segoe UI",sans-serif`;
    [...s].forEach((ch, k) => g.fillText(ch, x + 64, 256 + (k - (s.length - 1) / 2) * st)); })) });
  const cellPlane = (w, h, i, cols, rows) => { const g = new PlaneGeometry(w, h), u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setXY(k, ((i % cols) + u.getX(k)) / cols, 1 - (Math.floor(i / cols) + 1 - u.getY(k)) / rows); return g; };

  /** Build everything. items: [{ x, z, yaw, w, h, d, style, shops, detail }]; the street face of a building is its local -x side. */
  function build(items) {
    const M = () => new Matrix4(), Q = new Quaternion(), one = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
    const bM = [], bA = [], slabs = [], slabC = [], caps = [], capC = [], tanks = [], tankC = [], awn = [], awnC = [], signs = [], blades = [];
    const awnPal = ["#7a1f1a", "#1d4a3a", "#8c6a2a", "#23395c", "#8a8578"].map(Lc), tankPal = ["#9aa3ab", "#1f2a3a", "#b9b2a4"].map(Lc);
    items.forEach((b) => {
      const seed = Math.random(), frame = M().compose(new Vector3(b.x, 0, b.z), Q.setFromAxisAngle(up, b.yaw), one), front = -b.w / 2;
      const put = (x, y, z, sx, sy, sz, rot) => M().multiplyMatrices(frame, M().compose(new Vector3(x, y, z), rot ? new Quaternion().setFromEuler(rot) : new Quaternion(), new Vector3(sx, sy, sz)));
      bM.push(put(0, 0, 0, b.w, b.h, b.d)); bA.push([b.style, seed, b.shops ? 1 : 0, 0]);
      const r1 = (seed * 7.13) % 1, stone = new Color(...(b.style === STYLE.glass ? [0.06, 0.065, 0.075] : r1 < 0.45 ? [0.42, 0.35, 0.26] : r1 < 0.75 ? [0.46, 0.45, 0.43] : [0.28, 0.27, 0.27]));
      caps.push(put(0, b.h, 0, b.w + 0.35, 0.7, b.d + 0.35)); capC.push(stone);
      if (b.detail) {
        if (b.shops) { caps.push(put(0, GROUND - 0.08, 0, b.w + 0.3, 0.22, b.d + 0.3)); capC.push(stone); }
        if (b.style === STYLE.home) {
          const cw = b.d / Math.max(1, Math.floor(b.d / 3.1 + 0.5)), n = Math.round(b.d / cw), floors = Math.floor((b.h - (b.shops ? GROUND : 0)) / 3.1), odd = seed > 0.5 ? 1 : 0;
          for (let f = 0; f < floors; f++) for (let k = odd; k + 1 < n + 0.5; k += seed > 0.75 ? 3 : 2) { slabs.push(put(front - 0.62, (b.shops ? GROUND : 0) + f * 3.1, -b.d / 2 + (k + 0.5) * cw, 1, 1, cw * 0.94)); slabC.push(stone); }
        }
        // rooftop: stair house and the water tanks every Lebanese roof has
        caps.push(put(b.w * 0.15, b.h + 1.5, b.d * 0.1, 3, 2.6, 3)); capC.push(stone);
        for (let k = 0; k < 2 + ((seed * 10) | 0) % 3; k++) { tanks.push(put(front + 1.6 + (k % 2) * 1.9, b.h + 0.3, -b.d * 0.3 + k * 1.8, 1, 1, 1)); tankC.push(tankPal[(k + ((seed * 30) | 0)) % 3]); }
      }
      if (b.shops && b.detail) {
        const n = Math.max(1, Math.floor(b.d / 6.5));
        for (let k = 0; k < n; k++) {
          const z = -b.d / 2 + ((k + 0.5) * b.d) / n, i = (Math.random() * SIGNS.length) | 0;
          signs.push([i, put(front - 0.16, 3.52, z, 1, 1, 1, new Euler(0, -Math.PI / 2, 0))]);
          if (Math.random() < 0.45) { awn.push(put(front - 0.75, 2.85, z, 1.5, 0.05, (b.d / n) * 0.72, new Euler(0, 0, 0.3))); awnC.push(awnPal[(Math.random() * awnPal.length) | 0]); }
        }
        if (Math.random() < (b.neon ? 0.95 : 0.22)) blades.push([(Math.random() * BLADES.length) | 0, put(front - 0.85, 7.4, (Math.random() - 0.5) * b.d * 0.7, 1, 1, 1)]);
      }
    });
    const unit = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), boxG = (w, h, d, x, y, z) => new BoxGeometry(w, h, d).translate(x, y, z);
    scatter(unit, facade, bM, { attrs: bA });
    scatter(unit, solid, caps, { colors: capC });
    if (slabs.length) scatter(mergeBufferGeometries([boxG(1.25, 0.16, 1, 0, 0, 0), boxG(0.05, 0.05, 1, -0.6, 1.0, 0), boxG(0.04, 0.55, 1, -0.6, 0.42, 0), boxG(1.2, 0.05, 0.012, 0, 1.0, 0.49), boxG(1.2, 0.05, 0.012, 0, 1.0, -0.49)]), solid, slabs, { colors: slabC, reach: 260 });
    if (tanks.length) scatter(new CylinderGeometry(0.62, 0.62, 1.5, 12).translate(0, 0.95, 0), solid, tanks, { colors: tankC, reach: 260 });
    if (awn.length) scatter(unit, solid, awn, { colors: awnC, reach: 260 });
    const flat = (list, mat, make) => { if (!list.length) return; const m = new Mesh(mergeBufferGeometries(list.map(([i, mx]) => make(i).applyMatrix4(mx))), mat); scene.add(m); };
    flat(signs, signMat, (i) => cellPlane(4.6, 0.95, i, 2, 8));
    flat(blades, bladeMat, (i) => cellPlane(1.25, 4.6, i, 8, 1));
  }
  return { build, scatter, cull, solid, solidV };
}
