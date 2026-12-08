// Hologram face: a portrait texture turned into a flickering cyan projection,
// with a jaw warp driven by the agent's voice for lip-sync.

export const holoVertexShader = /* glsl */ `
uniform sampler2D uMap;
uniform float uDepth;
varying vec2 vUv;
varying float vLum;

void main() {
  vUv = uv;
  float lum = texture2D(uMap, uv).r;
  vLum = lum;
  vec3 p = position;
  // Bright areas (cheeks, nose, forehead) push forward: a faint relief.
  p.z += lum * uDepth;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const holoFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uTime;
uniform float uOpen;        // 0..1 mouth opening
uniform vec2 uMouth;        // mouth line centre (uv)
uniform float uMouthHalf;   // half mouth width (uv)
uniform float uChin;        // chin bottom (uv v)
uniform float uBrightness;
uniform float uGlitch;      // 0..1
uniform float uScan;        // speed of the sweep band
uniform vec3 uColor;
uniform vec3 uHot;
uniform float uTint;        // 0 = base colour, 1 = hot

varying vec2 vUv;

float hash(float n) { return fract(sin(n) * 43758.5453123); }

float lumAt(vec2 uv) { return texture2D(uMap, uv).r; }

void main() {
  vec2 uv = vUv;

  // --- Glitch: random horizontal tears on a few rows.
  float row = floor(uv.y * 60.0);
  float t = floor(uTime * 12.0);
  float tear = step(1.0 - uGlitch * 0.18, hash(row + t * 7.13));
  uv.x += (hash(row * 3.1 + t) - 0.5) * 0.06 * tear;

  // --- Lip-sync: the jaw (below the mouth line) slides down.
  float drop = uOpen * 0.045;
  float dx = abs(uv.x - uMouth.x);
  float jawW = 1.0 - smoothstep(uMouthHalf * 1.1, uMouthHalf * 2.6, dx);
  float jawH = smoothstep(uChin - 0.04, uChin + 0.06, uv.y);
  float below = step(uv.y, uMouth.y);
  float d = drop * jawW * jawH * below;
  vec2 suv = vec2(uv.x, uv.y + d);

  // Pixels that now look "through" the open mouth: dark interior, lip-shaped.
  float inside = 0.0;
  if (below > 0.5 && suv.y > uMouth.y) {
    float e = dx / uMouthHalf;
    inside = 1.0 - smoothstep(0.65, 1.0, e);
    suv.y = uMouth.y + 0.004;
  }

  float lum = lumAt(suv);

  // Edge detection: outlines read as projected light.
  float l = lumAt(suv - vec2(uTexel.x, 0.0));
  float r = lumAt(suv + vec2(uTexel.x, 0.0));
  float dn = lumAt(suv - vec2(0.0, uTexel.y));
  float up = lumAt(suv + vec2(0.0, uTexel.y));
  float edge = clamp(length(vec2(r - l, up - dn)) * 3.0, 0.0, 1.0);

  float body = pow(lum, 0.8) * 1.15 + edge * 0.9;
  body *= mix(1.0, 0.12, inside);

  // --- Hologram treatment.
  float scan = 0.72 + 0.28 * sin(gl_FragCoord.y * 1.6);
  float band = smoothstep(0.06, 0.0, abs(fract(uv.y * 0.6 - uTime * uScan) - 0.5) - 0.42);
  float flicker = 0.93 + 0.07 * sin(uTime * 37.0) * sin(uTime * 11.0);

  // Oval fade so the portrait floats without a hard frame.
  vec2 c = (vUv - vec2(0.5, 0.52)) * vec2(1.25, 1.0);
  float mask = 1.0 - smoothstep(0.32, 0.5, length(c));
  // Shoulders dissolve towards the bottom.
  mask *= smoothstep(0.02, 0.22, vUv.y);

  vec3 col = mix(uColor, uHot, uTint * 0.6);
  float intensity = body * scan * flicker * uBrightness + band * 0.25 * mask;
  vec3 rgb = col * intensity + uHot * edge * 0.25 * uBrightness;

  gl_FragColor = vec4(rgb * mask, mask * clamp(intensity, 0.0, 1.0));
}
`;

// Projector ring under the face.
export const ringVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const ringFragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float ring = smoothstep(0.08, 0.0, abs(r - 0.82)) + 0.5 * smoothstep(0.05, 0.0, abs(r - 0.6));
  float dash = 0.6 + 0.4 * step(0.5, fract(atan(p.y, p.x) * 6.0 / 3.14159 + uTime * 0.15));
  float glow = (1.0 - smoothstep(0.0, 0.9, r)) * 0.35;
  float a = (ring * dash + glow) * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
}
`;

// Light beam from the projector up to the face.
export const beamFragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;
void main() {
  // Wide at the top, narrow at the base.
  float halfW = mix(0.12, 0.5, vUv.y);
  float x = abs(vUv.x - 0.5);
  float cone = 1.0 - smoothstep(halfW * 0.6, halfW, x);
  float fade = smoothstep(1.0, 0.25, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
  float rays = 0.75 + 0.25 * sin(vUv.x * 60.0 + uTime * 0.8);
  float a = cone * fade * rays * 0.16 * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
}
`;
