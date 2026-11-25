/** GLSL for every actor in the world. */

export const particlesVS = /* glsl */ `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec4 aRnd;
uniform float uMix, uTime, uSize, uPix, uStill, uArc, uBrA, uBrB;
uniform vec3 uColA, uColB;
varying vec3 vCol;
varying float vA;
void main() {
  // each particle leaves a little later than its neighbour, so shapes pour instead of pop
  float m = clamp(uMix * 1.4 - aRnd.x * 0.4, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 p = mix(aFrom, aTo, m);
  // arc outward mid-flight
  vec3 off = normalize(aRnd.yzw - 0.5 + 0.0001);
  p += off * sin(m * 3.14159) * 2.2 * uArc;
  // ambient drift, frozen when the world goes still
  float n = uTime * 0.5;
  float drift = 0.07 * (1.0 - uStill);
  p += vec3(sin(n + aRnd.y * 40.0), cos(n * 0.8 + aRnd.z * 40.0), sin(n * 0.7 + aRnd.w * 40.0)) * drift;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.75 + 0.25 * sin(uTime * 2.0 + aRnd.x * 60.0) * (1.0 - uStill);
  // capped: particles that drift near the lens stay dust instead of swelling into bokeh discs
  gl_PointSize = min(uSize * uPix * (0.55 + aRnd.x * 0.9) * tw / -mv.z, 5.5 * uPix);
  vCol = mix(uColA, uColB, m) * mix(uBrA, uBrB, m);
  vA = 0.5 + aRnd.y * 0.5;
}`;

export const particlesFS = /* glsl */ `
varying vec3 vCol;
varying float vA;
uniform float uOpacity;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  a = a * a * vA * uOpacity;
  gl_FragColor = vec4(vCol * a, a);
}`;

/* Shards: the report is a grid of triangles that can fly apart. */
export const shardsVS = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aRnd;
uniform float uShatter;
varying vec2 vUv;
varying float vS;
mat3 rot(vec3 a, float t) {
  float s = sin(t), c = cos(t), oc = 1.0 - c;
  return mat3(oc*a.x*a.x+c, oc*a.x*a.y+a.z*s, oc*a.z*a.x-a.y*s,
              oc*a.x*a.y-a.z*s, oc*a.y*a.y+c, oc*a.y*a.z+a.x*s,
              oc*a.z*a.x+a.y*s, oc*a.y*a.z-a.x*s, oc*a.z*a.z+c);
}
void main() {
  vUv = uv;
  float s = clamp(uShatter * 1.35 - aRnd.w * 0.35, 0.0, 1.0);
  vec3 local = position - aCenter;
  vec3 ax = normalize(aRnd.xyz - 0.5 + 0.0001);
  local = rot(ax, s * (2.0 + aRnd.w * 7.0)) * local * (1.0 - s * 0.25);
  vec3 dir = vec3((aRnd.x - 0.5) * 2.4, (aRnd.y - 0.5) * 2.0, 0.4 + aRnd.z * 1.8);
  vec3 p = aCenter + local + dir * s * s * 16.0;
  vS = s;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

export const shardsFS = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity, uGlow;
varying vec2 vUv;
varying float vS;
void main() {
  vec4 c = texture2D(uMap, vUv);
  // the buried sentence breathes
  float sentence = step(0.315, vUv.y) * step(vUv.y, 0.415);
  c.rgb += vec3(1.0, 0.7, 0.28) * sentence * uGlow * 0.35;
  // shard edges catch amber light as they break
  c.rgb += vec3(1.0, 0.62, 0.25) * vS * 0.5;
  gl_FragColor = vec4(c.rgb, c.a * uOpacity * (1.0 - vS * 0.6));
}`;

/* Tunnel of records: instanced panels, grown and faded by distance to the camera. */
export const tunnelVS = /* glsl */ `
attribute vec4 aSeed;
uniform float uCamZ, uTime;
varying vec2 vUv;
varying vec4 vSeed;
varying float vFade;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float d = wp.z - uCamZ;            // negative = ahead of the camera
  float grow = smoothstep(-120.0, -18.0, d);
  vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  wp.xyz = c.xyz + (wp.xyz - c.xyz) * (0.2 + grow * 0.8);
  vFade = grow * (1.0 - smoothstep(-2.0, 6.0, d));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const tunnelFS = /* glsl */ `
uniform float uOpacity, uTime;
varying vec2 vUv;
varying vec4 vSeed;
varying float vFade;
void main() {
  vec2 uv = vUv;
  vec2 e = min(uv, 1.0 - uv);
  float border = 1.0 - smoothstep(0.0, 0.03, min(e.x, e.y * 1.6));
  float lines = 0.0;
  for (int i = 0; i < 4; i++) {
    float y = 0.72 - float(i) * 0.16;
    float w = 0.75 - float(i) * 0.12 - vSeed.y * 0.2;
    lines += step(abs(uv.y - y), 0.025) * step(0.08, uv.x) * step(uv.x, w);
  }
  vec3 ice = vec3(0.55, 0.62, 0.76);
  // a few records carry color: the information exists, it just isn't connected
  vec3 col = mix(ice, vSeed.rgb, step(0.9, vSeed.w));
  float flick = 0.85 + 0.15 * sin(uTime * 3.0 + vSeed.x * 50.0);
  vec3 c = vec3(0.07, 0.085, 0.13) + col * (border * 0.55 + lines * 0.22) * flick;
  float a = (0.55 + border * 0.45) * vFade * uOpacity;
  gl_FragColor = vec4(c * a, a);
}`;

/* Record cards: cold texture → lit texture as the thread reaches them. */
export const cardVS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const cardFS = /* glsl */ `
uniform sampler2D uCold, uLit;
uniform float uLitMix, uOpacity, uGlow;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec4 a = texture2D(uCold, vUv);
  vec4 b = texture2D(uLit, vUv);
  // the light sweeps across the card from left to right
  float sweep = smoothstep(vUv.x - 0.15, vUv.x + 0.15, uLitMix * 1.3 - 0.15);
  vec4 c = mix(a, b, sweep);
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.0, 0.035, min(e.x, e.y * 1.6));
  c.rgb += uColor * edge * uGlow * 0.9;
  gl_FragColor = vec4(c.rgb, c.a * uOpacity);
}`;

/* The thread: a tube that draws itself, can break, and can turn colour. */
export const threadVS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const threadFS = /* glsl */ `
uniform float uDraw, uGapA, uGapB, uTime, uOpacity, uDash;
uniform vec3 uColA, uColB, uColC;
varying vec2 vUv;
void main() {
  float u = vUv.x;
  if (u > uDraw) discard;
  if (u > uGapA && u < uGapB) discard;
  // before the gap: warm, connected. after: dashed, disconnected
  vec3 col = u < uGapA ? mix(uColA, uColB, u / max(uGapA, 0.001)) : uColC;
  float dash = u > uGapB ? step(0.45, fract(u * uDash)) : 1.0;
  if (dash < 0.5) discard;
  // a bright head travels at the drawing tip
  float head = smoothstep(uDraw - 0.025, uDraw, u);
  float pulse = 0.5 + 0.5 * sin(u * 120.0 - uTime * 6.0);
  vec3 c = col * (0.75 + pulse * 0.35) + vec3(1.0) * head * 0.8;
  gl_FragColor = vec4(c * uOpacity, uOpacity);
}`;

/* The dial: segments assemble from the void, then fill sector by sector. */
export const ringVS = /* glsl */ `
attribute vec4 aSeg; // x = index 0..1, yzw = scatter direction
uniform float uAssemble, uTime, uFill;
varying float vIdx;
varying float vLit;
void main() {
  vIdx = aSeg.x;
  vLit = step(aSeg.x, uFill);
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  vec3 dir = normalize(aSeg.yzw - 0.5 + 0.0001);
  float a = uAssemble;
  float k = (1.0 - a);
  wp.xyz += dir * k * k * 16.0;
  // lit segments lift slightly toward the viewer
  wp.z += vLit * 0.18;
  gl_Position = projectionMatrix * modelViewMatrix * wp;
}`;

export const ringFS = /* glsl */ `
uniform vec3 uC0, uC1, uC2, uC3, uC4;
uniform float uMono, uOpacity, uTime;
uniform vec3 uMonoCol;
varying float vIdx;
varying float vLit;
void main() {
  float s = vIdx * 5.0;
  vec3 c = s < 1.0 ? uC0 : s < 2.0 ? uC1 : s < 3.0 ? uC2 : s < 4.0 ? uC3 : uC4;
  c = mix(c, uMonoCol, uMono);
  vec3 off = vec3(0.12, 0.14, 0.2);
  float breathe = 0.85 + 0.15 * sin(uTime * 2.0 - vIdx * 12.0);
  vec3 col = mix(off, c * breathe, vLit);
  gl_FragColor = vec4(col * uOpacity, uOpacity);
}`;

/* Lens: chromatic aberration at the edges, vignette, multiplicative grain, flash, dim. */
export const lensFS = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime, uDim, uFlash, uAberr, uFloor;
uniform vec3 uBase;
uniform vec2 uRes;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);
  vec2 off = d * r2 * uAberr;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + off).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - off).b;
  // black level: bloom leaves a faint linear haze that sRGB output would lift into grey
  col = max(col - uFloor, 0.0) * (1.0 + uFloor * 4.0);
  // deep navy base, so pure black never looks flat
  col += uBase * (1.0 - clamp(dot(col, vec3(0.333)) * 8.0, 0.0, 1.0));
  // vignette
  col *= 1.0 - smoothstep(0.25, 0.95, r2 * 1.6) * 0.55;
  // multiplicative grain (never additive: additive turns everything grey)
  float g = hash(uv * uRes + fract(uTime) * 100.0);
  col *= 1.0 + (g - 0.5) * 0.09;
  // dim for reading
  col *= 1.0 - uDim;
  // transition flash
  // squared: sRGB output turns even a 1% linear white into visible grey, so the tail must vanish
  col = mix(col, vec3(0.93, 0.96, 1.0), uFlash * uFlash);
  gl_FragColor = vec4(col, 1.0);
}`;

export const passVS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
