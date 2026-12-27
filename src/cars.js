/* Low-detail everyday cars for traffic and kerbside parking, lofted from a side profile.
   Each kind is three geometries: painted panels, glass, and everything else (vertex-coloured).
   The nose points to +z; the car stands on y = 0. */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three";
import { mergeBufferGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const KINDS = {
  sedan: { L: 4.6, W: 0.9, axle: 1.38, r: 0.33,
    top: [[-2.3, 0.62], [-2.24, 0.9], [-2.0, 0.98], [-1.2, 0.99], [0.8, 0.95], [1.5, 0.88], [2.05, 0.76], [2.3, 0.56]],
    cab: [[-1.75, 0.97], [-1.0, 1.36], [-0.6, 1.43], [0.0, 1.44], [0.35, 1.38], [1.15, 0.94]], roof: [-0.98, 0.33], pillars: [[-1.55, -0.95], [-0.32, -0.32], [1.02, 0.36]] },
  hatch: { L: 4.0, W: 0.87, axle: 1.24, r: 0.31,
    top: [[-2.0, 0.62], [-1.95, 0.92], [-1.6, 1.0], [0.8, 0.98], [1.3, 0.92], [1.75, 0.8], [2.0, 0.58]],
    cab: [[-1.9, 0.98], [-1.55, 1.38], [-1.1, 1.48], [-0.1, 1.5], [0.2, 1.44], [1.0, 0.97]], roof: [-1.58, 0.2], pillars: [[-1.8, -1.5], [-0.42, -0.42], [0.88, 0.22]] },
  suv: { L: 4.65, W: 0.95, axle: 1.38, r: 0.38,
    top: [[-2.32, 0.7], [-2.28, 1.05], [-2.0, 1.13], [0.8, 1.11], [1.6, 1.05], [2.1, 0.96], [2.32, 0.7]],
    cab: [[-2.2, 1.1], [-1.95, 1.6], [-1.5, 1.72], [-0.1, 1.74], [0.25, 1.67], [1.05, 1.1]], roof: [-1.96, 0.25], pillars: [[-2.1, -1.9], [-1.15, -1.1], [-0.25, -0.25], [0.94, 0.27]] },
};
const curve = (pts, z) => {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) { const [a, p] = pts[i - 1], [b, q] = pts[i]; let t = (z - a) / (b - a); t = t * 0.6 + t * t * (3 - 2 * t) * 0.4; return p + (q - p) * t; }
  return pts[pts.length - 1][1];
};
/** Skin a list of cross-sections (each a list of [x, y], same length) at the given z positions. */
function loft(zs, secs, caps) {
  const n = secs[0].length, pos = [], idx = [];
  secs.forEach((s, i) => s.forEach(([x, y]) => pos.push(x, y, zs[i])));
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + 1, c = a + n, d = c + 1; idx.push(a, b, c, b, d, c); }
  if (caps) [0, zs.length - 1].forEach((i) => { const base = pos.length / 3, s = secs[i]; let my = 0; s.forEach(([x, y]) => { pos.push(x, y, zs[i]); my += y / n; }); pos.push(0, my, zs[i]);
    for (let j = 0; j < n - 1; j++) i ? idx.push(base + n, base + j, base + j + 1) : idx.push(base + n, base + j + 1, base + j); });
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.computeVertexNormals(); return g.toNonIndexed();
}
const mirror = (half) => [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
const strip = (g) => { const o = g.index ? g.toNonIndexed() : g; o.deleteAttribute("uv"); return o; };
const boxAt = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => strip(new BoxGeometry(w, h, d).applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1))));
const bar = (p, q, w, d) => { const a = new Vector3(...p), b = new Vector3(...q), v = b.clone().sub(a); return strip(new BoxGeometry(w, v.length(), d).applyMatrix4(new Matrix4().compose(a.add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), v.normalize()), new Vector3(1, 1, 1)))); };
const tint = (g, hex) => { const c = new Color(hex).convertSRGBToLinear(), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute("color", new Float32BufferAttribute(a, 3)); return g; };

export function carGeometry(name) {
  const K = KINDS[name], H = K.L / 2, r = K.r + 0.07, paint = [], trim = [];
  const zs = []; for (let i = 0; i <= 44; i++) zs.push(-H + (K.L * i) / 44);
  const wide = (z) => K.W * (1 - 0.16 * Math.pow(Math.abs(z) / H, 7));
  paint.push(loft(zs, zs.map((z) => {
    const w = wide(z), t = curve(K.top, z), end = Math.pow(Math.abs(z) / H, 10) * 0.1, b = 0.2 + end, h = t - b;
    const dz = Math.min(Math.abs(z - K.axle), Math.abs(z + K.axle)), arch = dz < r ? K.r + Math.sqrt(r * r - dz * dz) : 0, y = (v) => Math.max(arch, v);
    return mirror([[w * 0.95, y(b)], [w * 0.99, y(b + h * 0.3)], [w, y(b + h * 0.6)], [w * 0.985, y(b + h * 0.82)], [w * 0.93, t - 0.015], [w * 0.55, t + 0.015], [0, t + 0.025]]);
  }), true));
  // cabin: glass all round, with a painted roof skin and pillars laid over it
  const c0 = K.cab[0], c1 = K.cab[K.cab.length - 1], peak = Math.max(...K.cab.map((p) => p[1]));
  const belt = (z) => curve(K.top, z) - 0.02, side = (y, z) => K.W * (0.93 - 0.25 * Math.min(1, Math.max(0, (y - belt(z)) / (peak - belt(z)))));
  const cz = []; for (let i = 0; i <= 26; i++) cz.push(c0[0] + ((c1[0] - c0[0]) * i) / 26);
  const cab = (z, k) => { const b = belt(z), y = Math.max(b + 0.01, curve(K.cab, z)), m = b + (y - b) * 0.55; return { b, y, m, e: side(y, z) * k }; };
  const glass = loft(cz, cz.map((z) => { const c = cab(z, 1); return mirror([[side(c.b, z), c.b], [side(c.m, z), c.m], [c.e, c.y - 0.05 * Math.min(1, (c.y - c.b) * 4)], [c.e * 0.86, c.y], [0, c.y + 0.02]]); }), false);
  const rz = []; for (let i = 0; i <= 10; i++) rz.push(K.roof[0] + ((K.roof[1] - K.roof[0]) * i) / 10);
  paint.push(loft(rz, rz.map((z) => { const c = cab(z, 1.015); return mirror([[c.e * 1.01, c.y - 0.085], [c.e, c.y - 0.03], [c.e * 0.86, c.y + 0.015], [0, c.y + 0.035]]); }), true));
  K.pillars.forEach(([z0, z1]) => [-1, 1].forEach((s) => { const y0 = belt(z0), y1 = curve(K.cab, z1) - 0.05; paint.push(bar([s * side(y0, z0) * 1.0, y0, z0], [s * side(y1, z1) * 1.0, y1, z1], 0.035, 0.085)); }));
  [-1, 1].forEach((s) => paint.push(boxAt(0.17, 0.12, 0.1, s * (K.W + 0.07), belt(0.7) + 0.08, 0.72)));

  const lampY = name === "suv" ? 0.86 : 0.7, tailY = name === "suv" ? 0.95 : 0.8;
  const black = "#0a0b0d", add = (g, c) => trim.push(tint(g, c));
  add(boxAt(K.W * 1.7, 0.2, K.L * 0.93, 0, 0.27, 0), black);                                   // underbody, fills the arches with shadow
  add(boxAt(K.W * 1.7, 0.4, 0.5, 0, 0.5, K.axle), black); add(boxAt(K.W * 1.7, 0.4, 0.5, 0, 0.5, -K.axle), black);
  add(boxAt(K.W * 1.0, 0.13, 0.05, 0, lampY - 0.07, H - 0.015), black);                         // grille, lower intake, rear valance
  add(boxAt(K.W * 1.35, 0.12, 0.05, 0, 0.36, H - 0.0), black); add(boxAt(K.W * 1.5, 0.16, 0.05, 0, 0.34, -H), black);
  add(boxAt(0.5, 0.11, 0.02, 0, 0.5, H + 0.02), "#c9ccd0"); add(boxAt(0.5, 0.11, 0.02, 0, 0.6, -H - 0.02), "#c9ccd0");
  [-1, 1].forEach((s) => {
    add(boxAt(0.4, 0.12, 0.08, s * K.W * 0.66, lampY, H - 0.075, 0, s * 0.34), "#8f979f");
    add(boxAt(0.34, 0.13, 0.07, s * K.W * 0.68, tailY, -H + 0.035, 0, -s * 0.28), "#4a0808");
    add(boxAt(0.02, 0.05, K.L * 0.5, s * K.W * 0.985, 0.32, 0), black);
    [0.5, -0.45].forEach((z) => add(boxAt(0.02, 0.025, 0.15, s * (K.W + 0.004), belt(z) - 0.12, z), "#7b8087"));
    [K.axle, -K.axle].forEach((z) => {
      const at = (g, x) => strip(g.rotateZ(Math.PI / 2).translate(x, K.r, z));
      add(at(new CylinderGeometry(K.r, K.r, 0.22, 20), s * (K.W - 0.13)), "#0b0b0c");
      add(at(new CylinderGeometry(K.r * 0.68, K.r * 0.68, 0.01, 16), s * (K.W - 0.013)), "#24262a");
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; add(boxAt(0.02, K.r * 0.64, 0.07, s * (K.W - 0.005), K.r + Math.cos(a) * K.r * 0.33, z + Math.sin(a) * K.r * 0.33, a), "#9aa0a8"); }
    });
  });
  return { paint: mergeBufferGeometries(paint), glass, trim: mergeBufferGeometries(trim), lamp: { y: lampY, z: H - 0.03, x: K.W * 0.66 }, tail: { y: tailY, z: -H - 0.008, x: K.W * 0.66 } };
}
export const CAR_KINDS = Object.keys(KINDS);
export const CAR_COLORS = ["#d9dadb", "#15171b", "#7d838b", "#e6e4de", "#3c4148", "#5a0f12", "#12294a", "#a79c86"];
