/* eslint-disable @typescript-eslint/no-explicit-any */
/* The particle journey: one GPU particle system that morphs between scenes as
   the page scrolls. Between sections every particle tears off into dust, gets
   pulled through a black hole's accretion disk, and reassembles as the next
   scene. The cursor stirs the particles through a small fluid simulation. */

import { buildShape, dustShape, type ShapeData, type ShapeSpec } from "./shapes";

export type Place = "right" | "left" | "center" | "top";
export type SceneSpec = { shape: ShapeSpec; place: Place; vortexIn?: boolean };

/** How much the particles are moving right now, all 0..1. Read by the sound. */
export type MotionStats = {
  /** a scene is breaking apart / reassembling */
  transition: number;
  /** particles are being pulled through the black hole */
  vortex: number;
  /** the black hole is on screen (in transit or the contact scene) */
  hole: number;
  /** the cursor is stirring the particles */
  stir: number;
};

export const createMotionStats = (): MotionStats => ({ transition: 0, vortex: 0, hole: 0, stir: 0 });

const FOV = 35;
const CAM_Z = 6;

/* ───────── shaders ───────── */

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SPLAT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uTarget;
uniform float aspect, radius;
uniform vec3 color;
uniform vec2 pA, pB;
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}
void main() {
  vec2 asp = vec2(aspect, 1.0);
  float d = segDist(vUv * asp, pA * asp, pB * asp) / max(radius, 1e-4);
  gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + exp(-d * d * 6.0) * color, 1.0);
}`;

const CURL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 texelSize;
void main() {
  float L = texture2D(uVelocity, vUv - vec2(texelSize.x, 0.0)).y;
  float R = texture2D(uVelocity, vUv + vec2(texelSize.x, 0.0)).y;
  float T = texture2D(uVelocity, vUv + vec2(0.0, texelSize.y)).x;
  float B = texture2D(uVelocity, vUv - vec2(0.0, texelSize.y)).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`;

const VORTICITY = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uVelocity, uCurl;
uniform vec2 texelSize;
uniform float curl, dt;
void main() {
  float L = texture2D(uCurl, vUv - vec2(texelSize.x, 0.0)).x;
  float R = texture2D(uCurl, vUv + vec2(texelSize.x, 0.0)).x;
  float T = texture2D(uCurl, vUv + vec2(0.0, texelSize.y)).x;
  float B = texture2D(uCurl, vUv - vec2(0.0, texelSize.y)).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C;
  force.y *= -1.0;
  vec2 vel = texture2D(uVelocity, vUv).xy + force * dt;
  gl_FragColor = vec4(clamp(vel, -1000.0, 1000.0), 0.0, 1.0);
}`;

const DIVERGENCE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 texelSize;
void main() {
  vec2 vL = vUv - vec2(texelSize.x, 0.0), vR = vUv + vec2(texelSize.x, 0.0);
  vec2 vT = vUv + vec2(0.0, texelSize.y), vB = vUv - vec2(0.0, texelSize.y);
  float L = texture2D(uVelocity, vL).x, R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y, B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`;

const CLEAR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uTexture;
uniform float value;
void main() { gl_FragColor = value * texture2D(uTexture, vUv); }`;

const PRESSURE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPressure, uDivergence;
uniform vec2 texelSize;
void main() {
  float L = texture2D(uPressure, vUv - vec2(texelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(texelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, texelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, texelSize.y)).x;
  gl_FragColor = vec4((L + R + B + T - texture2D(uDivergence, vUv).x) * 0.25, 0.0, 0.0, 1.0);
}`;

const GRADIENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPressure, uVelocity;
uniform vec2 texelSize;
void main() {
  float L = texture2D(uPressure, vUv - vec2(texelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(texelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, texelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, texelSize.y)).x;
  gl_FragColor = vec4(texture2D(uVelocity, vUv).xy - vec2(R - L, T - B), 0.0, 1.0);
}`;

const ADVECT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uVelocity, uSource;
uniform vec2 texelSize;
uniform float dt, dissipation;
void main() {
  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
  gl_FragColor = vec4((dissipation * texture2D(uSource, coord)).rgb, 1.0);
}`;

// Shared by the simulation and the point shader so both agree on the disk.
const VORTEX_GLSL = /* glsl */ `
uniform float uTime;
float diskRadius(vec4 r) { return 0.55 + pow(r.x, 1.6) * 2.4; }
vec3 vortex(vec4 r) {
  float rad = diskRadius(r);
  float a = r.y * 6.28318 + uTime * 1.4 / pow(rad, 1.5);
  float h = (r.z - 0.5) * 0.06 * rad;
  vec3 p = vec3(cos(a) * rad, h, sin(a) * rad);
  float c = cos(1.15), s = sin(1.15);
  p.yz = mat2(c, -s, s, c) * p.yz;
  return p;
}`;

const SIM = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPos, uRnd, uTA, uTB, uFluidVel, uFluidDen;
uniform vec3 uOffA, uOffB;
uniform float uScaleA, uScaleB, uVScale, uT, uVortexAmt, uHZ, uMouse;
uniform mat4 uViewProj;
uniform mat3 uCamRot;
${VORTEX_GLSL}

vec3 curlNoise(vec3 p) {
  float d1y = 7.1 * cos(7.1 * p.y + 1.3) + 3.1 * cos(5.3 * p.z + 3.1 * p.y);
  float d1z = 5.3 * cos(5.3 * p.z + 3.1 * p.y);
  float d2z = 6.7 * cos(6.7 * p.z + 2.1) - 2.3 * cos(4.9 * p.x - 2.3 * p.z);
  float d2x = 4.9 * cos(4.9 * p.x - 2.3 * p.z);
  float d3x = 7.7 * cos(7.7 * p.x + 0.7) + 2.7 * cos(5.9 * p.y + 2.7 * p.x);
  float d3y = 5.9 * cos(5.9 * p.y + 2.7 * p.x);
  vec3 c = vec3(d3y - d2z, d1z - d3x, d2x - d1y);
  return c / (length(c) + 1e-5);
}

vec3 targetOf(vec4 t, vec3 off, float sc, vec4 r) {
  if (t.w > 1.5) return vortex(r) * sc + off;
  return t.xyz * sc + off;
}

void main() {
  vec4 r = texture2D(uRnd, vUv);
  vec3 a = targetOf(texture2D(uTA, vUv), uOffA, uScaleA, r);
  vec3 b = targetOf(texture2D(uTB, vUv), uOffB, uScaleB, r);
  vec3 dust = (a + b) * 0.5 + (r.xyz - 0.5) * vec3(3.2, 2.0, 2.4);
  vec3 mid = mix(dust, vortex(r) * uVScale, uVortexAmt);

  // each particle leaves and arrives at its own moment: the scene disintegrates
  float t = clamp(uT * 1.5 - r.w * 0.5, 0.0, 1.0);
  vec3 tgt = t < 0.5 ? mix(a, mid, smoothstep(0.0, 1.0, t * 2.0))
                     : mix(mid, b, smoothstep(0.0, 1.0, t * 2.0 - 1.0));
  float chaos = sin(3.14159 * t);

  vec3 pos = texture2D(uPos, vUv).xyz;
  pos += (tgt - pos) * mix(0.035, 0.1, r.z) * uHZ;
  pos += curlNoise(pos * 0.8 + uTime * 0.1) * chaos * 0.022 * uHZ;
  pos += curlNoise(pos * 2.0 + uTime * 0.2) * 0.0007 * uHZ;

  vec4 clip = uViewProj * vec4(pos, 1.0);
  vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
  vec2 vel = texture2D(uFluidVel, suv).xy;
  float den = min(texture2D(uFluidDen, suv).r, 1.0);
  pos += uCamRot * vec3(vel, length(vel) * (r.x - 0.5) * 1.2) * uMouse * den * uHZ;

  gl_FragColor = vec4(pos, 1.0);
}`;

const POINT_VERT = /* glsl */ `
uniform sampler2D uPos, uTA, uTB, uCA, uCB;
uniform float uT, uVortexAmt, uSize, uDPR, uBright;
attribute vec4 aRandom;
varying vec3 vCol;
${VORTEX_GLSL}
vec3 vortexCol(vec4 r) {
  float rad = diskRadius(r);
  vec3 g = vec3(0.463, 0.725, 0.0);
  return mix(g, vec3(1.0, 0.98, 0.9), smoothstep(1.4, 0.55, rad)) * (1.25 - rad * 0.25);
}
void main() {
  vec2 uv = position.xy;
  vec3 pos = texture2D(uPos, uv).xyz;
  vec3 vc = vortexCol(aRandom);
  vec3 dc = aRandom.y > 0.85 ? vec3(0.463, 0.725, 0.0) : vec3(0.45);
  vec3 mc = mix(dc, vc, uVortexAmt);
  vec3 ca = texture2D(uTA, uv).w > 1.5 ? vc : texture2D(uCA, uv).rgb;
  vec3 cb = texture2D(uTB, uv).w > 1.5 ? vc : texture2D(uCB, uv).rgb;
  float t = clamp(uT * 1.5 - aRandom.w * 0.5, 0.0, 1.0);
  vec3 col = t < 0.5 ? mix(ca, mc, smoothstep(0.0, 1.0, t * 2.0))
                     : mix(mc, cb, smoothstep(0.0, 1.0, t * 2.0 - 1.0));
  float twinkle = 0.85 + 0.15 * sin(uTime * 3.0 + aRandom.y * 40.0);
  vCol = col * uBright * twinkle;
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_PointSize = max(1.0, uSize * uDPR * mix(0.6, 1.4, aRandom.z) / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const POINT_FRAG = /* glsl */ `
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vCol * smoothstep(0.5, 0.1, d), 1.0);
}`;

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uAmt;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float ring = exp(-pow((d - 0.8) / 0.05, 2.0));
  float halo = exp(-max(d - 0.8, 0.0) * 6.0) * step(0.78, d) * 0.35;
  vec3 c = mix(vec3(0.463, 0.725, 0.0), vec3(1.0), ring * 0.6);
  gl_FragColor = vec4(c * (ring + halo) * uAmt, 1.0);
}`;

/* ───────── engine ───────── */

const mapClamp = (v: number, a: number, b: number, c: number, d: number) =>
  c + Math.min(Math.max((v - a) / (b - a), 0), 1) * (d - c);

export function startJourney(
  THREE: any,
  canvas: HTMLCanvasElement,
  specs: SceneSpec[],
  getU: () => number,
  onReady?: () => void,
  stats: MotionStats = createMotionStats(),
) {
  /* ── device profile ── */
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const isMobile = coarse || window.matchMedia("(max-width: 760px)").matches;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowEnd = (nav.hardwareConcurrency || 4) <= 4 || (nav.deviceMemory || 4) <= 4;
  const S = specs.length;
  let disposed = false;

  // The canvas is sized in CSS to the large viewport, so it doesn't jump when a
  // phone's address bar slides in and out.
  const size = () => ({ w: canvas.clientWidth || window.innerWidth, h: canvas.clientHeight || window.innerHeight });
  // Cap the pixels we shade per frame: keeps 4K TVs and retina tablets smooth.
  const MAX_PIXELS = coarse ? 1.8e6 : 3.2e6;
  let dprCap = coarse ? 1.5 : 2;
  const pickDPR = () => {
    const { w, h } = size();
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, dprCap, Math.sqrt(MAX_PIXELS / (w * h))));
  };
  let DPR = pickDPR();

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  // The simulation renders into float/half-float textures; without that the
  // caller falls back to the static version of the page.
  const hasFloat = renderer.extensions.has("EXT_color_buffer_float");
  if (!renderer.capabilities.isWebGL2 || !(hasFloat || renderer.extensions.has("EXT_color_buffer_half_float"))) {
    renderer.dispose();
    throw new Error("Journey: this device can't render float textures");
  }
  const POS_TYPE = hasFloat ? THREE.FloatType : THREE.HalfFloatType;
  renderer.setPixelRatio(DPR);
  renderer.setSize(size().w, size().h, false);
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, size().w / size().h, 0.1, 100);
  camera.position.set(0, 0, CAM_Z);

  /* fullscreen pass plumbing */
  const fsScene = new THREE.Scene();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  fsQuad.frustumCulled = false;
  fsScene.add(fsQuad);
  const disposables: any[] = [];
  const mat = (fragmentShader: string, uniforms: Record<string, any>) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])),
      depthTest: false,
      depthWrite: false,
    });
    disposables.push(m);
    return m;
  };
  const pass = (m: any, target: any) => {
    fsQuad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(fsScene, fsCam);
  };
  const makeRT = (w: number, h: number, type: any, filter: any) => {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type,
      format: THREE.RGBAFormat,
      minFilter: filter,
      magFilter: filter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
    disposables.push(rt);
    return rt;
  };
  const doubleRT = (w: number, h: number, type: any, filter: any) => {
    let a = makeRT(w, h, type, filter);
    let b = makeRT(w, h, type, filter);
    return {
      get read() { return a; },
      get write() { return b; },
      swap() { [a, b] = [b, a]; },
    };
  };

  /* ── fluid (cursor) ── */
  const SIM_RES = 128;
  const DYE_RES = 256;
  const H = THREE.HalfFloatType;
  const velocity = doubleRT(SIM_RES, SIM_RES, H, THREE.LinearFilter);
  const density = doubleRT(DYE_RES, DYE_RES, H, THREE.LinearFilter);
  const pressure = doubleRT(SIM_RES, SIM_RES, H, THREE.NearestFilter);
  const divergenceRT = makeRT(SIM_RES, SIM_RES, H, THREE.NearestFilter);
  const curlRT = makeRT(SIM_RES, SIM_RES, H, THREE.NearestFilter);
  const texel = new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES);
  const splatMat = mat(SPLAT, { uTarget: null, aspect: 1, radius: 0.01, color: new THREE.Vector3(), pA: new THREE.Vector2(), pB: new THREE.Vector2() });
  const curlMat = mat(CURL, { uVelocity: null, texelSize: texel });
  const vortMat = mat(VORTICITY, { uVelocity: null, uCurl: null, texelSize: texel, curl: 30, dt: 1 / 60 });
  const divMat = mat(DIVERGENCE, { uVelocity: null, texelSize: texel });
  const clearMat = mat(CLEAR, { uTexture: null, value: 0.95 });
  const presMat = mat(PRESSURE, { uPressure: null, uDivergence: null, texelSize: texel });
  const gradMat = mat(GRADIENT, { uPressure: null, uVelocity: null, texelSize: texel });
  const advMat = mat(ADVECT, { uVelocity: null, uSource: null, texelSize: texel, dt: 1 / 60, dissipation: 1 });

  const splat = (a: number[], b: number[], vx: number, vy: number, radius: number) => {
    const u = splatMat.uniforms;
    u.aspect.value = size().w / size().h;
    u.radius.value = radius / 200;
    u.pA.value.set(a[0], a[1]);
    u.pB.value.set(b[0], b[1]);
    u.uTarget.value = velocity.read.texture;
    u.color.value.set(vx, vy, 1);
    pass(splatMat, velocity.write);
    velocity.swap();
    u.uTarget.value = density.read.texture;
    u.color.value.set(1, 1, 1);
    pass(splatMat, density.write);
    density.swap();
  };
  const stepFluid = () => {
    curlMat.uniforms.uVelocity.value = velocity.read.texture;
    pass(curlMat, curlRT);
    vortMat.uniforms.uVelocity.value = velocity.read.texture;
    vortMat.uniforms.uCurl.value = curlRT.texture;
    pass(vortMat, velocity.write);
    velocity.swap();
    divMat.uniforms.uVelocity.value = velocity.read.texture;
    pass(divMat, divergenceRT);
    clearMat.uniforms.uTexture.value = pressure.read.texture;
    pass(clearMat, pressure.write);
    pressure.swap();
    presMat.uniforms.uDivergence.value = divergenceRT.texture;
    for (let i = 0; i < 5; i++) {
      presMat.uniforms.uPressure.value = pressure.read.texture;
      pass(presMat, pressure.write);
      pressure.swap();
    }
    gradMat.uniforms.uPressure.value = pressure.read.texture;
    gradMat.uniforms.uVelocity.value = velocity.read.texture;
    pass(gradMat, velocity.write);
    velocity.swap();
    advMat.uniforms.uVelocity.value = velocity.read.texture;
    advMat.uniforms.uSource.value = velocity.read.texture;
    advMat.uniforms.dissipation.value = 0.98;
    pass(advMat, velocity.write);
    velocity.swap();
    advMat.uniforms.uVelocity.value = velocity.read.texture;
    advMat.uniforms.uSource.value = density.read.texture;
    advMat.uniforms.dissipation.value = 0.96;
    pass(advMat, density.write);
    density.swap();
  };

  /* ── particles ── */
  // particle count: 16k on phones, 37k on modest machines/TVs, 65k otherwise
  const SIZE = isMobile ? 128 : lowEnd ? 192 : 256;
  const N = SIZE * SIZE;
  const randoms = new Float32Array(N * 4);
  const uvs = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 4; k++) randoms[i * 4 + k] = Math.random();
    uvs[i * 3] = ((i % SIZE) + 0.5) / SIZE;
    uvs[i * 3 + 1] = (Math.floor(i / SIZE) + 0.5) / SIZE;
  }
  const dataTex = (arr: Float32Array) => {
    const t = new THREE.DataTexture(arr, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    disposables.push(t);
    return t;
  };
  const rndTex = dataTex(randoms);

  type GpuShape = { pos: any; col: any; w: number; h: number; vortex: boolean };
  const toGpu = (s: ShapeData): GpuShape => ({ pos: dataTex(s.pos), col: dataTex(s.col), w: s.w, h: s.h, vortex: !!s.vortex });
  const dust = toGpu(dustShape(N));
  let shapes: GpuShape[] = specs.map(() => dust);
  let ready = false;

  // Build the landing scene first, then the rest one at a time, yielding
  // between them so a phone's main thread never freezes on load.
  void (async () => {
    for (let i = 0; i < S; i++) {
      if (disposed) return;
      let data: ShapeData;
      try {
        data = await buildShape(specs[i].shape, N);
      } catch (err) {
        console.warn(`Journey: scene ${i} couldn't be built, showing dust instead`, err);
        data = dustShape(N);
      }
      if (disposed) return;
      shapes = shapes.slice();
      shapes[i] = toGpu(data);
      if (i === 0) {
        ready = true;
        onReady?.();
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  })();

  const posRT = doubleRT(SIZE, SIZE, POS_TYPE, THREE.NearestFilter);
  const simMat = mat(SIM, {
    uPos: dust.pos,
    uRnd: rndTex,
    uTA: dust.pos,
    uTB: dust.pos,
    uFluidVel: null,
    uFluidDen: null,
    uOffA: new THREE.Vector3(),
    uOffB: new THREE.Vector3(),
    uScaleA: 1,
    uScaleB: 1,
    uVScale: 1,
    uT: 0,
    uVortexAmt: 0,
    uTime: 0,
    uHZ: 1,
    uMouse: 0.00035,
    uViewProj: new THREE.Matrix4(),
    uCamRot: new THREE.Matrix3(),
  });
  let firstSim = true;

  const BASE_BRIGHT = isMobile ? 0.75 : lowEnd ? 0.68 : 0.6;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(uvs, 3));
  geo.setAttribute("aRandom", new THREE.BufferAttribute(randoms, 4));
  disposables.push(geo);
  const pointsMat = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    uniforms: {
      uPos: { value: dust.pos },
      uTA: { value: dust.pos },
      uTB: { value: dust.pos },
      uCA: { value: dust.col },
      uCB: { value: dust.col },
      uT: { value: 0 },
      uVortexAmt: { value: 0 },
      uTime: { value: 0 },
      uSize: { value: isMobile ? 16 : 13 },
      uDPR: { value: DPR },
      uBright: { value: BASE_BRIGHT },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
  });
  disposables.push(pointsMat);
  const points = new THREE.Points(geo, pointsMat);
  points.frustumCulled = false;
  points.renderOrder = 1;
  scene.add(points);

  /* ── black hole: event horizon + photon ring ── */
  const holeGeo = new THREE.SphereGeometry(1, 48, 32);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const hole = new THREE.Mesh(holeGeo, holeMat);
  hole.renderOrder = 0;
  scene.add(hole);
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: { uAmt: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.renderOrder = 2;
  scene.add(glow);
  disposables.push(holeGeo, holeMat, glowGeo, glowMat);

  /* ── layout: fit each scene to its side of the screen ── */
  const view = () => {
    const { w, h } = size();
    const halfH = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * CAM_Z;
    const halfW = halfH * (w / h);
    // phones and portrait tablets stack: particles on top, copy below
    return { halfH, halfW, narrow: w <= 760 || w / h < 0.8 };
  };
  const vortexScale = () => {
    const { halfW, narrow } = view();
    return narrow ? Math.min(0.55, halfW / 2.2) : Math.min(1, halfW / 2.6);
  };
  const placement = (i: number, out: any) => {
    const s = shapes[i];
    const { halfH, halfW, narrow } = view();
    if (s.vortex) {
      out.set(0, narrow ? halfH * 0.12 : 0, 0);
      return vortexScale();
    }
    let wd: number;
    let hd: number;
    if (narrow) {
      wd = halfW * 1.8;
      hd = halfH * 0.8;
      out.set(0, halfH * 0.4, 0);
    } else {
      switch (specs[i].place) {
        case "right":
          wd = halfW * 0.82; hd = halfH * 1.5; out.set(halfW * 0.48, 0, 0); break;
        case "left":
          wd = halfW * 0.82; hd = halfH * 1.5; out.set(-halfW * 0.48, 0, 0); break;
        case "top":
          wd = halfW * 1.6; hd = halfH * 0.75; out.set(0, halfH * 0.42, 0); break;
        default:
          wd = halfW * 1.5; hd = halfH * 1.5; out.set(0, 0, 0);
      }
    }
    return Math.min(wd / s.w, hd / s.h);
  };

  /* ── input ── */
  const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const prev = { x: mouse.x, y: mouse.y };
  let lastSplat = 0;
  const onMouse = (e: PointerEvent) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  };
  const onTouch = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    if (e.type === "touchstart") {
      prev.x = t.clientX;
      prev.y = t.clientY;
    }
    mouse.x = t.clientX;
    mouse.y = t.clientY;
  };
  let lastW = size().w;
  let lastH = size().h;
  const applySize = () => {
    const { w, h } = size();
    lastW = w;
    lastH = h;
    DPR = pickDPR();
    renderer.setPixelRatio(DPR);
    renderer.setSize(w, h, false);
    pointsMat.uniforms.uDPR.value = DPR;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const onResize = () => {
    const { w, h } = size();
    if (w === lastW && h === lastH) return; // e.g. a phone's toolbar sliding
    applySize();
  };
  window.addEventListener("pointermove", onMouse, { passive: true });
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  window.addEventListener("resize", onResize);

  /* ── loop ── */
  const clock = new THREE.Clock();
  const camTarget = new THREE.Vector3();
  let time = 0;
  let raf = 0;
  let hidden = false;

  /* ── adaptive quality: if the frame rate sags, step down until it holds ──
     1: lower resolution  2: native-ish resolution  3–4: draw fewer particles */
  let level = 0;
  let meterFrames = 0;
  let meterStart = 0;
  const resetMeter = () => {
    meterFrames = 0;
    meterStart = performance.now() + 1500; // let things settle before measuring
  };
  const stepDown = () => {
    level++;
    if (level === 1) dprCap = Math.min(dprCap, 1.25);
    else if (level === 2) dprCap = 1;
    else {
      const f = level === 3 ? 0.6 : 0.35;
      geo.setDrawRange(0, Math.floor(N * f));
      pointsMat.uniforms.uBright.value = BASE_BRIGHT * Math.pow(1 / f, 0.35);
    }
    if (level <= 2) applySize();
    resetMeter();
  };
  resetMeter();

  const onVis = () => {
    hidden = document.hidden;
    clock.getDelta();
    resetMeter();
  };
  document.addEventListener("visibilitychange", onVis);

  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (hidden) return;
    const dt = Math.min(clock.getDelta(), 1 / 20);
    time += dt;
    const HZ = dt * 60;
    const { w, h } = size();

    // frame-rate meter (two-second windows)
    const nowMs = performance.now();
    if (ready && level < 4 && nowMs > meterStart) {
      meterFrames++;
      const elapsed = nowMs - meterStart;
      if (elapsed > 2000) {
        if ((meterFrames * 1000) / elapsed < 45) stepDown();
        else resetMeter();
      }
    }

    // where we are on the journey
    const u = Math.min(Math.max(getU(), 0), S - 1);
    let k = Math.min(Math.floor(u), Math.max(S - 2, 0));
    const frac = u - k;
    let T = Math.min(Math.max((frac - 0.4) / 0.6, 0), 1);
    if (S === 1) { k = 0; T = 0; }
    const A = k;
    const B = Math.min(k + 1, S - 1);
    const vortexAmt = specs[B].vortexIn ? 1 : 0;
    const chaos = Math.sin(Math.PI * T) * vortexAmt;
    const camChaos = reduceMotion ? chaos * 0.3 : chaos;
    const holeAmt = Math.max(
      chaos,
      shapes[A].vortex ? 1 - T : 0,
      shapes[B].vortex ? T : 0,
      ready ? 0 : 0.6,
    );
    stats.transition = Math.sin(Math.PI * T);
    stats.vortex = chaos;
    stats.hole = ready ? holeAmt : 0;

    // camera: gaze follows the cursor, dives toward the hole mid-transition
    // (on touch screens the finger is scrolling, so the gaze stays centred)
    const mx = coarse ? 0 : (mouse.x / w) * 2 - 1;
    const my = coarse ? 0 : -((mouse.y / h) * 2 - 1);
    camTarget.set(mx * 0.55 + Math.sin(time * 0.15) * 0.2, my * 0.35, CAM_Z - camChaos * 1.6);
    camera.position.lerp(camTarget, 0.05);
    camera.fov = FOV + camChaos * 18;
    camera.updateProjectionMatrix();
    camera.lookAt(0, 0, 0);
    camera.rotateZ(camChaos * 0.35);
    camera.updateMatrixWorld();

    // cursor → fluid
    const dx = mouse.x - prev.x;
    const dy = mouse.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.01) {
      const now = performance.now();
      const from = now - lastSplat > 50 ? mouse : prev;
      const mult = mapClamp(len, 0, 15, 0, 10);
      splat(
        [from.x / w, 1 - from.y / h],
        [mouse.x / w, 1 - mouse.y / h],
        dx * mult,
        -dy * mult,
        mapClamp(len, 0, 5, 0, 60) * 0.6 * (isMobile ? 0.8 : 1),
      );
      lastSplat = now;
    }
    // quick rise while the cursor moves, slow fall as the particles settle back
    const stirNow = Math.min(len / 40, 1);
    stats.stir += (stirNow - stats.stir) * (stirNow > stats.stir ? 0.25 : 0.04) * HZ;
    stats.stir = Math.min(Math.max(stats.stir, 0), 1);
    prev.x = mouse.x;
    prev.y = mouse.y;
    stepFluid();

    // particle sim
    const su = simMat.uniforms;
    su.uPos.value = firstSim ? dust.pos : posRT.read.texture;
    firstSim = false;
    su.uTA.value = shapes[A].pos;
    su.uTB.value = shapes[B].pos;
    su.uScaleA.value = placement(A, su.uOffA.value);
    su.uScaleB.value = placement(B, su.uOffB.value);
    su.uVScale.value = vortexScale();
    su.uT.value = T;
    su.uVortexAmt.value = vortexAmt;
    su.uTime.value = time;
    su.uHZ.value = HZ;
    su.uFluidVel.value = velocity.read.texture;
    su.uFluidDen.value = density.read.texture;
    su.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    su.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    pass(simMat, posRT.write);
    posRT.swap();

    const pu = pointsMat.uniforms;
    pu.uPos.value = posRT.read.texture;
    pu.uTA.value = shapes[A].pos;
    pu.uTB.value = shapes[B].pos;
    pu.uCA.value = shapes[A].col;
    pu.uCB.value = shapes[B].col;
    pu.uT.value = T;
    pu.uVortexAmt.value = vortexAmt;
    pu.uTime.value = time;

    // black hole sits wherever the disk is
    const vs = vortexScale();
    const holeY = shapes[B].vortex || shapes[A].vortex ? (view().narrow ? view().halfH * 0.12 : 0) : 0;
    const R = 0.42 * vs * holeAmt;
    hole.visible = R > 0.005;
    hole.scale.setScalar(Math.max(R, 0.0001));
    hole.position.set(0, holeY, 0);
    glow.visible = hole.visible;
    glow.position.copy(hole.position);
    glow.quaternion.copy(camera.quaternion);
    glow.scale.setScalar(Math.max(R * 2.6, 0.0001));
    glowMat.uniforms.uAmt.value = holeAmt;

    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  };
  frame();

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onMouse);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("touchmove", onTouch);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVis);
    shapes.forEach((s) => {
      if (s !== dust) {
        s.pos.dispose();
        s.col.dispose();
      }
    });
    disposables.forEach((d) => d.dispose());
    fsQuad.geometry.dispose();
    renderer.dispose();
  };
}
