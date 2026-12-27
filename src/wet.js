/* Wet ground: a small mirrored render of the scene, smeared into the asphalt, paving and sea.
   Things on layer 1 (the ground and anything under it, rain, light decals) are left out of the mirror. */
import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Vector3, WebGLRenderTarget } from "three";

export const NO_MIRROR = 1;
/** Seen by the camera but not by the mirror. */
export const hideFromMirror = (o) => { o.traverse((c) => c.layers.set(NO_MIRROR)); return o; };

export function createWet(renderer, scene, camera, { on, scale }) {
  const uniforms = { uRefl: { value: null }, uReflM: { value: new Matrix4() }, uReflOn: { value: on ? 1 : 0 }, uWetT: { value: 0 } };
  const cam = new PerspectiveCamera();
  let rt = null, w = 0, h = 0, tick = 0;
  if (on) {
    rt = new WebGLRenderTarget(16, 16, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
    uniforms.uRefl.value = rt.texture;
  }
  const dir = new Vector3();

  /** Redraw the mirror (every other frame is enough: the lookup matrix is kept with the picture). */
  function render(t, css) {
    uniforms.uWetT.value = t;
    if (!uniforms.uReflOn.value || tick++ % 2) return;
    const nw = Math.max(64, Math.round(css.w * scale)), nh = Math.max(64, Math.round(css.h * scale));
    if (nw !== w || nh !== h) { w = nw; h = nh; rt.setSize(w, h); }
    camera.updateMatrixWorld();
    camera.getWorldDirection(dir);
    cam.position.set(camera.position.x, -camera.position.y, camera.position.z);
    dir.y = -dir.y; dir.add(cam.position);
    cam.up.set(0, 1, 0); cam.lookAt(dir); cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    uniforms.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null);
  }

  /** Give a standard material a wet surface. gloss: how mirror-like; puddles: how much standing water; tiles: paving size in metres (0 = none). */
  function wetten(mat, { gloss = 1, puddles = 1, tiles = 0 } = {}) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = "varying vec3 vWp;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vWp=(modelMatrix*vec4(transformed,1.0)).xyz;");
      sh.fragmentShader = `varying vec3 vWp; uniform sampler2D uRefl; uniform mat4 uReflM; uniform float uReflOn,uWetT;
        float wh(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
        float wn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x),f.y); }
        ` + sh.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>
          float wPud=smoothstep(0.50,0.70,wn(vWp.xz*0.21)*0.7+wn(vWp.xz*0.9+7.0)*0.3)*${puddles.toFixed(2)};
          ${tiles ? `{ vec2 tp=vWp.xz/${tiles.toFixed(2)}; vec2 tf=abs(fract(tp)-0.5), tw=fwidth(tp); float ln=max(smoothstep(0.5-0.02-tw.x,0.5,tf.x),smoothstep(0.5-0.02-tw.y,0.5,tf.y))*(1.0-clamp(max(tw.x,tw.y)*2.0,0.0,1.0));
            diffuseColor.rgb*=(0.82+0.36*wh(floor(tp)))*(1.0-0.55*ln); }` : ""}
          diffuseColor.rgb*=mix(0.85+0.3*wn(vWp.xz*0.6),0.55,wPud);`)
        .replace("#include <output_fragment>", `if(uReflOn>0.5){
          vec3 wv=cameraPosition-vWp; float wd=length(wv); wv/=wd;
          vec2 rip=vec2(wn(vWp.xz*7.0+uWetT*vec2(3.1,-2.3)),wn(vWp.xz*7.0+31.0-uWetT*vec2(2.7,3.3)))-0.5;
          vec2 grit=vec2(wn(vWp.xz*31.0),wn(vWp.xz*31.0+17.0))-0.5;
          vec4 rc=uReflM*vec4(vWp,1.0); vec2 ruv=rc.xy/rc.w+(rip*0.006+grit*mix(0.014,0.001,wPud))*min(1.0,14.0/wd);
          float st=mix(0.030,0.004,wPud), lb=mix(2.6,0.3,wPud); vec3 rr=vec3(0.0);
          rr+=min(texture2D(uRefl,ruv,lb).rgb,vec3(3.0))*0.32;
          rr+=min(texture2D(uRefl,ruv+vec2(0.0,st),lb).rgb,vec3(3.0))*0.22; rr+=min(texture2D(uRefl,ruv-vec2(0.0,st),lb).rgb,vec3(3.0))*0.22;
          rr+=min(texture2D(uRefl,ruv+vec2(0.0,st*2.4),lb+0.6).rgb,vec3(3.0))*0.12; rr+=min(texture2D(uRefl,ruv-vec2(0.0,st*2.4),lb+0.6).rgb,vec3(3.0))*0.12;
          float fr=0.05+0.95*pow(1.0-clamp(wv.y,0.0,1.0),4.0);
          outgoingLight+=rr*fr*mix(0.55,1.0,wPud)*${gloss.toFixed(2)};
        }
        #include <output_fragment>`);
    };
    mat.customProgramCacheKey = () => `wet${gloss}|${puddles}|${tiles}`;
    return mat;
  }
  return { uniforms, render, wetten, get on() { return uniforms.uReflOn.value > 0; }, off() { uniforms.uReflOn.value = 0; }, dispose() { if (rt) rt.dispose(); } };
}
