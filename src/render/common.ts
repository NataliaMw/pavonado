export const HEADER = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vScreen;
in vec2 vLocal;
out vec4 outColor;
uniform vec4 uCamera;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float sum = 0.0;
  float gain = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += gain * noise(p);
    p = p * 2.03 + 17.1;
    gain *= 0.5;
  }
  return sum;
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
void cameraRay(vec2 screen, out vec3 origin, out vec3 direction) {
  float s = sin(uCamera.w);
  float k = cos(uCamera.w);
  vec2 p = screen - uCamera.xy * 0.5;
  origin = vec3(uCamera.x * 0.5, uCamera.y * 0.5 + uCamera.z * s, uCamera.z * k);
  direction = normalize(vec3(p.x, -s * uCamera.z + k * p.y, -k * uCamera.z - s * p.y));
}
const vec3 LIGHT = normalize(vec3(-0.52, -0.56, 0.65));
`
