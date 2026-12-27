import { ActiveEmber, CELL_STATE, FuelTypeId } from '../types/simulation';
import { FUEL_PROPS } from './fireEngine';

export const RENDER_W = 1600;
export const RENDER_H = 1280;

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  // Flip Y so UV (0,0) = top-left (north-west) matching simulation grid indexing
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Cinema-grade 1600x1280 procedural wildfire shader:
// - Mathematically C2-continuous 4-tap GPU Cubic B-Spline texture interpolation
//   (completely eliminates 90-degree grid steps & bilinear diamond sawtooth!)
// - Multi-scale domain-warped ridged FBM flame tongues for crisp photographic fire filaments
// - Physical blackbody glow, twinkling micro-embers, translucent ash scar & volumetric downwind smoke
const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_fireTex;   // R: continuous preheat/burn, G: smooth active intensity, B: scar/coal heat, A: backburn
uniform sampler2D u_tactTex;   // R: firebreak, G: retardant, B: moisture, A: fuelTypeNorm
uniform vec2 u_windDir;        // Downwind unit vector in UV space (+x east, +y south)
uniform float u_windSpeed;     // 0..1 normalized wind speed
uniform float u_time;
uniform float u_showFire;
uniform float u_showSmoke;
uniform float u_showFuel;
uniform vec2 u_gridSize;       // Simulation grid dimensions

// Exact C2-continuous Cubic B-Spline weights (zero ringing, zero 90-deg grid staircase)
vec4 cubicBSplineWeights(float t) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - t;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  float w = 6.0 - x - y - z;
  return vec4(x, y, z, w) * (1.0 / 6.0);
}

// Hardware-accelerated 4-tap Bicubic B-Spline sampler
vec4 sampleBicubic(sampler2D tex, vec2 uv, vec2 texSize) {
  vec2 tc = uv * texSize - 0.5;
  vec2 f = fract(tc);
  vec2 base = tc - f;

  vec4 wx = cubicBSplineWeights(f.x);
  vec4 wy = cubicBSplineWeights(f.y);

  float w0x = wx.x + wx.y;
  float w1x = wx.z + wx.w;
  float w0y = wy.x + wy.y;
  float w1y = wy.z + wy.w;

  float ox0 = clamp((base.x - 0.5 + wx.y / max(w0x, 1e-5)) / texSize.x, 0.001, 0.999);
  float ox1 = clamp((base.x + 1.5 + wx.w / max(w1x, 1e-5)) / texSize.x, 0.001, 0.999);
  float oy0 = clamp((base.y - 0.5 + wy.y / max(w0y, 1e-5)) / texSize.y, 0.001, 0.999);
  float oy1 = clamp((base.y + 1.5 + wy.w / max(w1y, 1e-5)) / texSize.y, 0.001, 0.999);

  vec4 s00 = texture2D(tex, vec2(ox0, oy0));
  vec4 s10 = texture2D(tex, vec2(ox1, oy0));
  vec4 s01 = texture2D(tex, vec2(ox0, oy1));
  vec4 s11 = texture2D(tex, vec2(ox1, oy1));

  float tx = w1x / max(w0x + w1x, 1e-5);
  float ty = w1y / max(w0y + w1y, 1e-5);

  return mix(mix(s00, s10, tx), mix(s01, s11, tx), ty);
}

// Smooth gradient-style value noise
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); // quintic C2 smoothstep
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.07 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.09 + vec2(5.1, 11.4);
    a *= 0.5;
  }
  return v;
}

// Ridged multifractal noise — produces sharp, organic licking flame tongues instead of soft blobs
float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    v += a * (n * n);
    p = rot * p * 2.12 + vec2(9.2, 17.6);
    a *= 0.48;
  }
  return clamp(v, 0.0, 1.0);
}

vec3 blackbodyFire(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.14, 0.03, 0.02);
  vec3 c1 = vec3(0.72, 0.09, 0.02);
  vec3 c2 = vec3(0.99, 0.36, 0.04);
  vec3 c3 = vec3(1.00, 0.72, 0.14);
  vec3 c4 = vec3(1.00, 0.95, 0.66);
  vec3 c5 = vec3(1.00, 0.99, 0.94);

  vec3 col = mix(c0, c1, smoothstep(0.00, 0.22, t));
  col = mix(col, c2, smoothstep(0.20, 0.48, t));
  col = mix(col, c3, smoothstep(0.45, 0.72, t));
  col = mix(col, c4, smoothstep(0.70, 0.90, t));
  col = mix(col, c5, smoothstep(0.88, 1.00, t));
  return col;
}

vec3 fuelPalette(float idNorm) {
  int id = int(floor(idNorm * 5.0 + 0.5));
  if (id == 0) return vec3(0.12, 0.35, 0.62);
  if (id == 1) return vec3(0.43, 0.46, 0.50);
  if (id == 2) return vec3(0.80, 0.70, 0.28);
  if (id == 3) return vec3(0.58, 0.45, 0.24);
  if (id == 4) return vec3(0.17, 0.46, 0.27);
  return vec3(0.85, 0.42, 0.67);
}

void main() {
  vec2 uv = v_uv;
  vec2 windDrift = u_windDir * (0.35 + u_windSpeed * 1.45);

  // Two-scale organic domain warp (macro natural fingers + fine flickering licks)
  vec2 macroCoord = uv * vec2(26.0, 21.0) - windDrift * u_time * 0.22;
  vec2 fineCoord = uv * vec2(78.0, 64.0) - windDrift * u_time * 0.72;
  vec2 macroWarp = (vec2(fbm3(macroCoord), fbm3(macroCoord + vec2(21.4, 8.7))) - 0.5) * (3.2 / u_gridSize);
  vec2 fineWarp = (vec2(fbm3(fineCoord), fbm3(fineCoord + vec2(11.3, 19.8))) - 0.5) * (1.4 / u_gridSize);
  vec2 totalWarp = macroWarp + fineWarp;

  // C2-continuous bicubic fire field — ZERO 90-degree staircase or bilinear diamonds!
  vec4 fireSmooth = sampleBicubic(u_fireTex, clamp(uv + totalWarp, 0.002, 0.998), u_gridSize);
  // Wider smooth sample for soft atmospheric firelight glow
  vec4 fireBloom = sampleBicubic(u_fireTex, clamp(uv + macroWarp * 0.5, 0.002, 0.998), u_gridSize * 0.55);
  // Smooth bicubic tactical barriers too
  vec4 tact = sampleBicubic(u_tactTex, uv, u_gridSize);

  // Crisp high-resolution procedural details (evaluated at full 1600x1280 pixel fidelity!)
  float fineGrain = fbm4(uv * vec2(190.0, 155.0));
  float flameRidge = ridgedFbm(uv * vec2(96.0, 78.0) - windDrift * u_time * 1.35 + totalWarp * 18.0);
  float flameFine = ridgedFbm(uv * vec2(185.0, 150.0) - windDrift * u_time * 2.1);
  float sparkNoise = vnoise(uv * vec2(340.0, 275.0) + vec2(sin(u_time * 3.1) * 0.25, cos(u_time * 2.7) * 0.25));

  vec3 outRgb = vec3(0.0);
  float outA = 0.0;

  // 1. Optional Fuel Model overlay
  if (u_showFuel > 0.5) {
    float rawFuelId = texture2D(u_tactTex, uv).a;
    vec3 fCol = fuelPalette(rawFuelId);
    float fAlpha = 0.34 + (fineGrain - 0.5) * 0.06;
    outRgb = fCol;
    outA = fAlpha;
  }

  // 2. Smooth organic suppression overlays (Dozer mineral soil, Phos-Chek retardant, Water mist)
  float fb = tact.r;
  float ret = tact.g;
  float moist = tact.b;

  if (fb > 0.28) {
    float fbMask = smoothstep(0.28, 0.68, fb + (fineGrain - 0.5) * 0.16);
    vec3 soilCol = mix(vec3(0.64, 0.51, 0.32), vec3(0.84, 0.69, 0.42), fineGrain);
    float a = fbMask * 0.50;
    outRgb = mix(outRgb, soilCol, a);
    outA = max(outA, a);
  }

  if (ret > 0.05) {
    float retMask = smoothstep(0.05, 0.62, ret + (fineGrain - 0.5) * 0.20);
    vec3 retCol = mix(vec3(0.76, 0.09, 0.19), vec3(0.96, 0.18, 0.30), fineGrain);
    float a = retMask * 0.66;
    outRgb = mix(outRgb, retCol, a);
    outA = max(outA, a);
  }

  if (moist > 0.06) {
    float mMask = smoothstep(0.06, 0.70, moist + (fineGrain - 0.5) * 0.18);
    vec3 waterCol = vec3(0.24, 0.76, 0.98);
    float a = mMask * 0.40;
    outRgb = mix(outRgb, waterCol, a);
    outA = max(outA, a);
  }

  if (u_showFire > 0.5) {
    float preheat = fireSmooth.r;
    float activeInt = fireSmooth.g;
    float burnedVal = fireSmooth.b;
    float isBackburn = fireSmooth.a;

    // 3. Organic charred burn scar (smooth feathered edge, zero staircase!)
    float scarField = burnedVal + preheat * 0.32 + (fineGrain - 0.5) * 0.15;
    float scarMask = smoothstep(0.18, 0.48, scarField);
    if (scarMask > 0.005) {
      vec3 ashCol = mix(vec3(0.04, 0.035, 0.045), vec3(0.11, 0.095, 0.105), fineGrain);
      float scarAlpha = scarMask * (0.54 + fineGrain * 0.16);
      outRgb = mix(outRgb, ashCol, scarAlpha);
      outA = max(outA, scarAlpha);

      // Pinpoint twinkling cooling coals inside fresh burn scar
      float coalEnergy = max(0.0, (burnedVal - 0.50) * 2.0);
      if (coalEnergy > 0.03) {
        float coalSpots = smoothstep(0.76, 0.96, sparkNoise * 0.72 + fineGrain * 0.32);
        float twinkle = 0.62 + 0.38 * sin(u_time * 8.0 + sparkNoise * 28.0);
        float cGlow = coalEnergy * coalSpots * twinkle;
        vec3 coalCol = blackbodyFire(0.28 + cGlow * 0.60);
        outRgb = mix(outRgb, coalCol, clamp(cGlow * 1.45, 0.0, 0.92));
        outA = max(outA, cGlow * 0.85);
      }
    }

    // 4. Soft radiant firelight bloom around active flames
    float bloom = smoothstep(0.04, 0.78, fireBloom.g) * (0.55 + 0.45 * flameRidge);
    if (bloom > 0.005) {
      vec3 glowCol = vec3(1.0, 0.34, 0.05);
      float glowA = bloom * 0.34;
      outRgb = outRgb + glowCol * glowA;
      outA = max(outA, glowA);
    }

    // 5. Razor-sharp organic active flame ribbon (ridged multifractal tongues!)
    float tongueMix = flameRidge * 0.65 + flameFine * 0.35;
    float flameField = activeInt * (0.68 + 0.68 * tongueMix) + preheat * 0.10 * flameFine;
    // Crisp threshold produces fine licking flame filaments with zero blocky steps
    float flameMask = smoothstep(0.18, 0.38, flameField);

    if (flameMask > 0.005) {
      float hotCore = clamp(
        activeInt * 0.72 + tongueMix * 0.44 + (sparkNoise - 0.5) * 0.14,
        0.0,
        1.0
      );
      vec3 flameCol = blackbodyFire(hotCore);

      if (isBackburn > 0.4 && hotCore < 0.78) {
        flameCol = mix(flameCol, vec3(1.0, 0.62, 0.18), 0.28);
      }

      float fAlpha = clamp(flameMask * (0.85 + hotCore * 0.15), 0.0, 0.98);
      outRgb = mix(outRgb, flameCol, fAlpha);
      outA = max(outA, fAlpha);
    }

    // 6. Volumetric billowing downwind smoke plume
    if (u_showSmoke > 0.5) {
      float smokeAccum = 0.0;
      float underlitAccum = 0.0;
      float plumeReach = 0.022 + u_windSpeed * 0.068;
      for (int s = 1; s <= 7; s++) {
        float sf = float(s) / 7.0;
        vec2 advectUv = uv - u_windDir * (sf * plumeReach);
        vec2 billowCoord = uv * vec2(18.0, 15.0) - u_windDir * (u_time * (0.35 + u_windSpeed * 0.85)) + vec2(sf * 2.1, -sf * 1.4);
        float billow = fbm3(billowCoord);
        vec2 perp = vec2(-u_windDir.y, u_windDir.x);
        vec2 spreadOffset = perp * ((billow - 0.5) * (0.014 + sf * 0.042));
        vec2 sampleUv = clamp(advectUv + spreadOffset, 0.002, 0.998);

        float srcActive = texture2D(u_fireTex, sampleUv).g;
        float weight = (1.0 - sf * 0.72) * (0.52 + 0.48 * billow);
        smokeAccum += srcActive * weight;
        if (s <= 2) {
          underlitAccum += srcActive * (1.0 - sf * 0.5);
        }
      }

      float smokeDensity = clamp(smokeAccum * 0.24, 0.0, 0.56);
      if (smokeDensity > 0.015) {
        float wisp = fbm4(uv * vec2(26.0, 22.0) - u_windDir * u_time * (0.45 + u_windSpeed * 1.1));
        float finalSmoke = clamp(smokeDensity * (0.55 + 0.72 * wisp), 0.0, 0.54);
        float fireLit = clamp(underlitAccum * 0.45, 0.0, 0.85);
        vec3 coolSmoke = vec3(0.54, 0.57, 0.62);
        vec3 warmSmoke = vec3(0.84, 0.52, 0.34);
        vec3 smokeCol = mix(coolSmoke, warmSmoke, fireLit * 0.65);

        float maskOverFlame = 1.0 - smoothstep(0.52, 0.88, activeInt) * 0.78;
        float sa = finalSmoke * maskOverFlame;
        outRgb = mix(outRgb, smokeCol, sa);
        outA = clamp(outA + sa * (1.0 - outA), 0.0, 0.96);
      }
    }
  }

  gl_FragColor = vec4(outRgb * outA, outA);
}
`;

// Crisp additive glowing ember-streak shader for downwind flying firebrands
const EMBER_VERT_SRC = `
attribute vec2 a_pos;
attribute float a_alpha;
varying float v_alpha;
void main() {
  v_alpha = a_alpha;
  vec2 ndc = vec2(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const EMBER_FRAG_SRC = `
precision mediump float;
varying float v_alpha;
void main() {
  vec3 col = mix(vec3(1.0, 0.52, 0.12), vec3(1.0, 0.92, 0.58), v_alpha);
  float a = clamp(v_alpha, 0.0, 1.0);
  gl_FragColor = vec4(col * a, a);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('Seer fire shader compile error:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGLRenderingContext, vSrc: string, fSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('Seer fire shader link error:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export interface FireRenderInputs {
  gridW: number;
  gridH: number;
  state: Uint8Array;
  fuelType: Uint8Array;
  ignitionProgress: Float32Array;
  fuelRemaining: Float32Array;
  coalHeat: Float32Array;
  intensity: Float32Array;
  firebreak: Float32Array;
  retardant: Float32Array;
  moistureBoost: Float32Array;
  isBackburn: Uint8Array;
  activeEmbers: ActiveEmber[];
  windDx: number;
  windDy: number;
  windSpeedMph: number;
  showFire: boolean;
  showSmoke: boolean;
  showFuelMap: boolean;
  timeSec: number;
}

/**
 * Hardware-accelerated 1600x1280 WebGL wildfire renderer with exact C2-continuous
 * 4-tap Cubic B-Spline filtering and multi-scale ridged FBM flame tongues.
 */
export class WebGLFireRenderer {
  private gl: WebGLRenderingContext | null = null;
  private quadProgram: WebGLProgram | null = null;
  private emberProgram: WebGLProgram | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private emberBuf: WebGLBuffer | null = null;
  private fireTex: WebGLTexture | null = null;
  private tactTex: WebGLTexture | null = null;

  private fireBytes: Uint8Array;
  private tactBytes: Uint8Array;
  private emberVerts = new Float32Array(260 * 6);
  private gridW: number;
  private gridH: number;
  private boundCanvas: HTMLCanvasElement | null = null;
  private initialized = false;
  private failed = false;

  private uFireTex: WebGLUniformLocation | null = null;
  private uTactTex: WebGLUniformLocation | null = null;
  private uWindDir: WebGLUniformLocation | null = null;
  private uWindSpeed: WebGLUniformLocation | null = null;
  private uTime: WebGLUniformLocation | null = null;
  private uShowFire: WebGLUniformLocation | null = null;
  private uShowSmoke: WebGLUniformLocation | null = null;
  private uShowFuel: WebGLUniformLocation | null = null;
  private uGridSize: WebGLUniformLocation | null = null;

  constructor(gridW: number, gridH: number) {
    this.gridW = gridW;
    this.gridH = gridH;
    this.fireBytes = new Uint8Array(gridW * gridH * 4);
    this.tactBytes = new Uint8Array(gridW * gridH * 4);
  }

  private init(canvas: HTMLCanvasElement): boolean {
    if (this.initialized && this.boundCanvas === canvas) return true;
    if (this.failed && this.boundCanvas === canvas) return false;
    this.boundCanvas = canvas;
    this.initialized = false;
    this.failed = false;

    canvas.width = RENDER_W;
    canvas.height = RENDER_H;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: true,
      depth: false,
      stencil: false,
    });
    if (!gl) {
      this.failed = true;
      return false;
    }

    const quadProgram = createProgram(gl, VERT_SRC, FRAG_SRC);
    const emberProgram = createProgram(gl, EMBER_VERT_SRC, EMBER_FRAG_SRC);
    if (!quadProgram || !emberProgram) {
      this.failed = true;
      return false;
    }

    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const emberBuf = gl.createBuffer();

    const makeLinearTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    };

    this.gl = gl;
    this.quadProgram = quadProgram;
    this.emberProgram = emberProgram;
    this.quadBuf = quadBuf;
    this.emberBuf = emberBuf;
    this.fireTex = makeLinearTex();
    this.tactTex = makeLinearTex();

    this.uFireTex = gl.getUniformLocation(quadProgram, 'u_fireTex');
    this.uTactTex = gl.getUniformLocation(quadProgram, 'u_tactTex');
    this.uWindDir = gl.getUniformLocation(quadProgram, 'u_windDir');
    this.uWindSpeed = gl.getUniformLocation(quadProgram, 'u_windSpeed');
    this.uTime = gl.getUniformLocation(quadProgram, 'u_time');
    this.uShowFire = gl.getUniformLocation(quadProgram, 'u_showFire');
    this.uShowSmoke = gl.getUniformLocation(quadProgram, 'u_showSmoke');
    this.uShowFuel = gl.getUniformLocation(quadProgram, 'u_showFuel');
    this.uGridSize = gl.getUniformLocation(quadProgram, 'u_gridSize');

    this.initialized = true;
    return true;
  }

  render(canvas: HTMLCanvasElement, input: FireRenderInputs): boolean {
    if (!this.init(canvas) || !this.gl || !this.quadProgram || !this.emberProgram) {
      return false;
    }

    const gl = this.gl;
    if (canvas.width !== RENDER_W || canvas.height !== RENDER_H) {
      canvas.width = RENDER_W;
      canvas.height = RENDER_H;
    }

    const size = this.gridW * this.gridH;
    const fBytes = this.fireBytes;
    const tBytes = this.tactBytes;

    // Pack CONTINUOUS sub-cell fields (no hard binary 0->215 cliffs at cell borders!)
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      const st = input.state[i];

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (st === CELL_STATE.BURNING) {
        r = 255;
        const leadBoost = input.fuelRemaining[i] > 0.5 ? 1.12 : 0.86;
        g = Math.min(255, Math.round(input.intensity[i] * leadBoost * 215));
        b = Math.min(255, Math.round((0.55 + (1 - input.fuelRemaining[i]) * 0.45) * 255));
        a = input.isBackburn[i] ? 255 : 0;
      } else if (st === CELL_STATE.BURNED) {
        r = 0;
        g = 0;
        b = Math.min(255, Math.round((0.46 + input.coalHeat[i] * 0.54) * 255));
      } else if (input.ignitionProgress[i] > 0.04) {
        const ip = input.ignitionProgress[i];
        r = Math.min(255, Math.round(ip * 245));
        // Smooth sub-cell ramp into active intensity eliminates binary edge stepping!
        if (ip > 0.35) {
          const ramp = (ip - 0.35) / 0.65;
          g = Math.min(200, Math.round(ramp * ramp * 165));
        }
      }

      fBytes[p] = r;
      fBytes[p + 1] = g;
      fBytes[p + 2] = b;
      fBytes[p + 3] = a;

      tBytes[p] = Math.min(255, Math.round(input.firebreak[i] * 255));
      tBytes[p + 1] = Math.min(255, Math.round(input.retardant[i] * 255));
      tBytes[p + 2] = Math.min(255, Math.round(input.moistureBoost[i] * 255));
      tBytes[p + 3] = Math.min(255, Math.round((input.fuelType[i] / 5) * 255));
    }

    gl.viewport(0, 0, RENDER_W, RENDER_H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fireTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.gridW,
      this.gridH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      fBytes
    );

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tactTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.gridW,
      this.gridH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      tBytes
    );

    gl.useProgram(this.quadProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    const aPos = gl.getAttribLocation(this.quadProgram, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    gl.uniform1i(this.uFireTex, 0);
    gl.uniform1i(this.uTactTex, 1);
    gl.uniform2f(this.uWindDir, input.windDx, input.windDy);
    gl.uniform1f(this.uWindSpeed, Math.min(1.0, input.windSpeedMph / 65));
    gl.uniform1f(this.uTime, input.timeSec);
    gl.uniform1f(this.uShowFire, input.showFire ? 1.0 : 0.0);
    gl.uniform1f(this.uShowSmoke, input.showSmoke ? 1.0 : 0.0);
    gl.uniform1f(this.uShowFuel, input.showFuelMap ? 1.0 : 0.0);
    gl.uniform2f(this.uGridSize, this.gridW, this.gridH);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (input.showFire && input.activeEmbers.length > 0) {
      const count = Math.min(250, input.activeEmbers.length);
      const verts = this.emberVerts;
      for (let i = 0; i < count; i++) {
        const e = input.activeEmbers[i];
        const lifeFrac = Math.max(0.15, 1 - e.life / e.maxLife);
        const hx = e.x / this.gridW;
        const hy = e.y / this.gridH;
        const tx = (e.x - e.vx * 2.2) / this.gridW;
        const ty = (e.y - e.vy * 2.2) / this.gridH;
        const o = i * 6;
        verts[o] = hx;
        verts[o + 1] = hy;
        verts[o + 2] = lifeFrac;
        verts[o + 3] = tx;
        verts[o + 4] = ty;
        verts[o + 5] = lifeFrac * 0.08;
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.emberProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.emberBuf);
      gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, count * 6), gl.DYNAMIC_DRAW);

      const ePos = gl.getAttribLocation(this.emberProgram, 'a_pos');
      const eAlpha = gl.getAttribLocation(this.emberProgram, 'a_alpha');
      gl.enableVertexAttribArray(ePos);
      gl.vertexAttribPointer(ePos, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(eAlpha);
      gl.vertexAttribPointer(eAlpha, 1, gl.FLOAT, false, 12, 8);

      gl.drawArrays(gl.LINES, 0, count * 2);
      gl.disableVertexAttribArray(eAlpha);
    }

    gl.flush();
    return true;
  }
}

export function renderFire2DFallback(canvas: HTMLCanvasElement, input: FireRenderInputs): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (canvas.width !== input.gridW || canvas.height !== input.gridH) {
    canvas.width = input.gridW;
    canvas.height = input.gridH;
  }
  const img = ctx.createImageData(input.gridW, input.gridH);
  const d = img.data;
  const n = input.gridW * input.gridH;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (input.showFuelMap) {
      const fp = FUEL_PROPS[input.fuelType[i] as FuelTypeId];
      d[p] = fp.color[0];
      d[p + 1] = fp.color[1];
      d[p + 2] = fp.color[2];
      d[p + 3] = 95;
    }
    if (input.showFire) {
      if (input.state[i] === CELL_STATE.BURNED) {
        d[p] = 18;
        d[p + 1] = 16;
        d[p + 2] = 20;
        d[p + 3] = 160;
      } else if (input.state[i] === CELL_STATE.BURNING) {
        d[p] = 255;
        d[p + 1] = Math.min(245, Math.round(95 + input.intensity[i] * 140));
        d[p + 2] = 25;
        d[p + 3] = 240;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}
