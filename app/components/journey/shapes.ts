/* CPU-side particle shapes. Each builder returns N target positions (xyz, w=1;
   w=2 marks the black-hole vortex, which the GPU computes itself) and N colours,
   plus the shape's local width/height so the engine can fit it to the screen. */

export type ShapeData = {
  pos: Float32Array;
  col: Float32Array;
  w: number;
  h: number;
  vortex?: boolean;
};

export type ShapeSpec =
  | { kind: "image"; src: string; mode: "portrait" | "screen" | "silhouette" }
  | { kind: "text"; text: string }
  | { kind: "helix" }
  | { kind: "planet" }
  | { kind: "vortex" };

const GREEN: [number, number, number] = [0.463, 0.725, 0.0];
const rand = Math.random;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = encodeURI(src);
  });

// Weighted random index picker over a weight array (binary search on the CDF).
function picker(weights: Float32Array) {
  const cdf = new Float32Array(weights.length);
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += weights[i];
    cdf[i] = sum;
  }
  return () => {
    const x = rand() * sum;
    let lo = 0;
    let hi = cdf.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

function alloc(N: number) {
  return { pos: new Float32Array(N * 4), col: new Float32Array(N * 4) };
}

function put(arr: Float32Array, i: number, a: number, b: number, c: number, d = 1) {
  arr[i * 4] = a;
  arr[i * 4 + 1] = b;
  arr[i * 4 + 2] = c;
  arr[i * 4 + 3] = d;
}

export async function imageShape(src: string, N: number, mode: "portrait" | "screen" | "silhouette"): Promise<ShapeData> {
  const img = await loadImage(src);
  const max = 300;
  const r = img.naturalWidth / img.naturalHeight;
  const cw = r >= 1 ? max : Math.round(max * r);
  const ch = r >= 1 ? Math.round(max / r) : max;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;

  const lumAt = (i: number) => (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  const weights = new Float32Array(cw * ch);
  for (let i = 0; i < weights.length; i++) {
    const a = data[i * 4 + 3] / 255;
    const lum = lumAt(i);
    weights[i] =
      mode === "portrait" ? a * (0.06 + Math.pow(lum, 1.3)) : mode === "screen" ? a * (0.3 + 0.7 * lum) : a;
  }
  const pick = picker(weights);
  const { pos, col } = alloc(N);

  for (let n = 0; n < N; n++) {
    const idx = pick();
    const px = idx % cw;
    const py = Math.floor(idx / cw);
    const fx = ((px + rand()) / cw) * 2 - 1;
    const fy = 1 - ((py + rand()) / ch) * 2;
    const x = fx * r;
    const y = fy;
    const lum = lumAt(idx);
    const R = data[idx * 4] / 255;
    const G = data[idx * 4 + 1] / 255;
    const B = data[idx * 4 + 2] / 255;

    if (mode === "portrait") {
      // brightness gives relief, plus a soft bulge so the figure reads as a bust in 3D
      const z = (lum - 0.5) * 0.35 + (1 - Math.min(1, fx * fx + fy * fy)) * 0.45 + (rand() - 0.5) * 0.04;
      put(pos, n, x, y, z);
      if (rand() < 0.035) put(col, n, GREEN[0], GREEN[1], GREEN[2]);
      else {
        const c = Math.max(lum, 0.12);
        put(col, n, c, c, c * 0.97);
      }
    } else if (mode === "screen") {
      // gently curved display
      put(pos, n, x, y, -x * x * 0.06 + (rand() - 0.5) * 0.03);
      const g = 0.25;
      put(col, n, R + (lum - R) * g, G + (lum - G) * g, B + (lum - B) * g);
    } else {
      put(pos, n, x, y, (rand() - 0.5) * 0.12);
      if (rand() < 0.35) put(col, n, GREEN[0], GREEN[1], GREEN[2]);
      else put(col, n, 0.85, 0.85, 0.85);
    }
  }
  return { pos, col, w: 2 * r, h: 2 };
}

export async function textShape(text: string, N: number): Promise<ShapeData> {
  try {
    await document.fonts.load('600 200px "Tusker Grotesk"');
  } catch {
    /* fall back to the next font in the stack */
  }
  const font = '600 200px "Tusker Grotesk", Impact, "Arial Narrow", sans-serif';
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font;
  const tw = Math.ceil(measure.measureText(text).width);
  const cw = tw + 40;
  const ch = 240;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.font = font;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 20, ch / 2 + 6);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const weights = new Float32Array(cw * ch);
  for (let i = 0; i < weights.length; i++) weights[i] = data[i * 4 + 3] > 128 ? 1 : 0;
  const pick = picker(weights);
  const r = cw / ch;
  const { pos, col } = alloc(N);
  for (let n = 0; n < N; n++) {
    const idx = pick();
    const fx = (((idx % cw) + rand()) / cw) * 2 - 1;
    const fy = 1 - ((Math.floor(idx / cw) + rand()) / ch) * 2;
    const z = (rand() - 0.5) * 0.24; // extruded letters
    put(pos, n, fx * r, fy, z);
    const shade = 0.45 + 0.55 * ((z + 0.12) / 0.24);
    if (rand() < 0.15) put(col, n, GREEN[0] * shade, GREEN[1] * shade, 0);
    else put(col, n, 0.92 * shade, 0.92 * shade, 0.92 * shade);
  }
  return { pos, col, w: 2 * r, h: 2 };
}

// Double helix with five glowing nodes: one per role on the timeline.
export function helixShape(N: number): ShapeData {
  const { pos, col } = alloc(N);
  const turns = 2.2;
  const R = 0.55;
  const RUNGS = 22;
  for (let n = 0; n < N; n++) {
    const u = rand();
    if (u < 0.62) {
      const s = rand() < 0.5 ? 0 : 1;
      const t = rand();
      const ang = t * Math.PI * 2 * turns + s * Math.PI;
      const j = () => (rand() - 0.5) * 0.06;
      put(pos, n, Math.cos(ang) * R + j(), (t * 2 - 1) * 1.5 + j(), Math.sin(ang) * R + j());
      if (s === 0) put(col, n, 0.85, 0.85, 0.85);
      else put(col, n, GREEN[0] * 0.8, GREEN[1] * 0.8, 0);
    } else if (u < 0.82) {
      const k = Math.floor(rand() * RUNGS);
      const t = (k + 0.5) / RUNGS;
      const ang = t * Math.PI * 2 * turns;
      const f = rand();
      const x = Math.cos(ang) * R * (1 - 2 * f);
      const z = Math.sin(ang) * R * (1 - 2 * f);
      put(pos, n, x, (t * 2 - 1) * 1.5 + (rand() - 0.5) * 0.02, z);
      put(col, n, 0.3, 0.3, 0.3);
    } else {
      const k = Math.floor(rand() * 5);
      const y = 1.3 - (k / 4) * 2.6;
      const d = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
      const l = Math.hypot(d[0], d[1], d[2]) || 1;
      const rr = 0.17 * Math.cbrt(rand());
      put(pos, n, (d[0] / l) * rr, y + (d[1] / l) * rr, (d[2] / l) * rr);
      put(col, n, GREEN[0] * 1.2, GREEN[1] * 1.2, 0.1);
    }
  }
  return { pos, col, w: 1.6, h: 3.3 };
}

// Banded planet with an atmosphere and a tilted ring.
export function planetShape(N: number): ShapeData {
  const { pos, col } = alloc(N);
  const light = [-0.6, 0.45, 0.65];
  const ll = Math.hypot(light[0], light[1], light[2]);
  const ca = Math.cos(0.38);
  const sa = Math.sin(0.38);
  const cb = Math.cos(-0.3);
  const sb = Math.sin(-0.3);
  for (let n = 0; n < N; n++) {
    const u = rand();
    if (u < 0.58) {
      const g = () => {
        const a = rand() || 1e-6;
        return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * rand());
      };
      let x = g();
      let y = g();
      let z = g();
      const l = Math.hypot(x, y, z) || 1;
      x /= l;
      y /= l;
      z /= l;
      const shell = u < 0.5 ? 0.9 : 0.93 + rand() * 0.12;
      put(pos, n, x * shell, y * shell, z * shell);
      const shade = 0.15 + 0.85 * Math.max(0, (x * light[0] + y * light[1] + z * light[2]) / ll);
      if (u >= 0.5) put(col, n, GREEN[0] * 0.3, GREEN[1] * 0.3, 0);
      else if (Math.sin(Math.asin(y) * 9) > 0.55) put(col, n, GREEN[0] * shade, GREEN[1] * shade, 0);
      else {
        const c = (0.35 + 0.35 * rand()) * shade;
        put(col, n, c, c, c);
      }
    } else {
      let rr = 0;
      do rr = 1.2 + Math.pow(rand(), 0.8) * 0.75;
      while (rr > 1.55 && rr < 1.61);
      const a = rand() * Math.PI * 2;
      let x = Math.cos(a) * rr;
      let y = (rand() - 0.5) * 0.02;
      let z = Math.sin(a) * rr;
      // tilt around x, then z
      const y1 = y * ca - z * sa;
      z = y * sa + z * ca;
      y = y1;
      const x1 = x * cb - y * sb;
      y = x * sb + y * cb;
      x = x1;
      put(pos, n, x, y, z);
      const m = rand();
      put(col, n, 0.75 * (1 - m) + GREEN[0] * m, 0.75 * (1 - m) + GREEN[1] * m, 0.75 * (1 - m));
    }
  }
  return { pos, col, w: 4.0, h: 2.6 };
}

export function vortexShape(N: number): ShapeData {
  const { pos, col } = alloc(N);
  for (let n = 0; n < N; n++) put(pos, n, 0, 0, 0, 2);
  return { pos, col, w: 6, h: 6, vortex: true };
}

// Loose starting cloud, used until the real shapes have loaded.
export function dustShape(N: number): ShapeData {
  const { pos, col } = alloc(N);
  for (let n = 0; n < N; n++) {
    const r = 3.5 * Math.cbrt(rand());
    const a = rand() * Math.PI * 2;
    const c = rand() * 2 - 1;
    const s = Math.sqrt(1 - c * c);
    put(pos, n, Math.cos(a) * s * r, c * r * 0.6, Math.sin(a) * s * r);
    const g = rand() < 0.12;
    put(col, n, g ? GREEN[0] : 0.35, g ? GREEN[1] : 0.35, g ? 0 : 0.35);
  }
  return { pos, col, w: 7, h: 5 };
}

export function buildShape(spec: ShapeSpec, N: number): Promise<ShapeData> {
  switch (spec.kind) {
    case "image":
      return imageShape(spec.src, N, spec.mode);
    case "text":
      return textShape(spec.text, N);
    case "helix":
      return Promise.resolve(helixShape(N));
    case "planet":
      return Promise.resolve(planetShape(N));
    case "vortex":
      return Promise.resolve(vortexShape(N));
  }
}
