import { HEADER } from './common'

export const BENCH_SHADER = `${HEADER}
uniform vec4 uRings[3];
uniform float uUnit;
uniform float uWall;
uniform float uKind;

float cuts(vec2 p) {
  float depth = 0.0;
  for (int i = 0; i < 40; i++) {
    float f = float(i);
    vec2 a = vec2(hash(vec2(f, 1.0)), hash(vec2(f, 2.0))) * uCamera.xy / uUnit;
    float turn = (hash(vec2(f, 3.0)) - 0.5) * 2.6;
    float size = 10.0 + pow(hash(vec2(f, 4.0)), 3.0) * 120.0;
    vec2 dir = vec2(cos(turn), sin(turn));
    vec2 q = p - a;
    float s = clamp(dot(q, dir), 0.0, size);
    float taper = sin(3.14159 * s / size);
    depth = max(depth, smoothstep(1.3 * taper + 0.2, 0.0, length(q - dir * s)) * taper);
  }
  return depth;
}

vec3 plaster(vec2 p) {
  float rough = fbm(p * 0.018) * 0.6 + fbm(p * 0.13) * 0.3 + noise(p * 0.7) * 0.1;
  float above = fbm((p - LIGHT.xy * 3.0) * 0.018) * 0.6 + fbm((p - LIGHT.xy * 3.0) * 0.13) * 0.3 + noise((p - LIGHT.xy * 3.0) * 0.7) * 0.1;
  float relief = clamp((rough - above) * 3.2, -0.3, 0.3);
  vec3 blue = toLinear(vec3(0.13, 0.33, 0.43));
  vec3 old = toLinear(vec3(0.72, 0.55, 0.33));
  float flaked = smoothstep(0.7, 0.72, fbm(p * 0.009 + 4.0) + 0.05 * noise(p * 0.11)) * 0.65;
  vec3 color = mix(blue, old, flaked) * (0.78 + 0.45 * rough) * (1.0 + relief);
  return color;
}

float daylight(vec2 n) {
  vec2 w = n - vec2(0.3, 0.34);
  w = vec2(w.x - w.y * 0.5, w.y + w.x * 0.18);
  float pane = smoothstep(0.07, -0.04, max(abs(w.x) - 0.34, abs(w.y) - 0.6));
  float bars = smoothstep(0.004, 0.022, abs(w.x + 0.02)) * smoothstep(0.004, 0.026, abs(w.y - 0.04));
  return pane * mix(0.35, 1.0, bars);
}

void main() {
  vec3 origin;
  vec3 direction;
  cameraRay(vScreen, origin, direction);
  vec3 world = origin + direction * (-origin.z / direction.z);
  vec2 p = world.xy / uUnit;
  vec2 n = vScreen / uCamera.xy;
  if (uKind > 0.5) {
    vec3 color = plaster(vScreen) * 0.78;
    color *= mix(vec3(0.5, 0.52, 0.6), vec3(1.75, 1.45, 1.1), daylight(n * vec2(1.0, 0.95)));
    color *= 1.0 - 0.45 * smoothstep(0.3, 0.95, length(n - vec2(0.42, 0.4)));
    outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 160.0, 1.0);
    return;
  }

  float body = fbm(p * 0.0065);
  float mottle = fbm(p * 0.035 + body * 3.0);
  float grit = noise(p * 0.55);
  vec3 stone = mix(toLinear(vec3(0.17, 0.2, 0.2)), toLinear(vec3(0.33, 0.35, 0.32)), smoothstep(0.25, 0.75, body));
  stone *= 0.72 + 0.56 * mottle + 0.14 * (grit - 0.5);
  float vein = abs(fbm(p * vec2(0.004, 0.011) + fbm(p * 0.01) * 1.6) - 0.47);
  stone += vec3(0.075, 0.085, 0.075) * smoothstep(0.012, 0.0, vein) * smoothstep(0.35, 0.7, mottle);
  stone += vec3(0.09) * step(0.965, noise(p * 0.8 + 11.0)) * grit;
  float cut = cuts(p);
  float lip = cuts(p - LIGHT.xy * 1.7);
  stone *= 1.0 - cut * 0.35;
  stone += vec3(0.11, 0.12, 0.11) * max(lip - cut * 0.4, 0.0);

  for (int i = 0; i < 3; i++) {
    if (uRings[i].z <= 0.0) continue;
    vec2 q = p - uRings[i].xy;
    float r = length(q) + (fbm(q * 0.05 + float(i) * 9.0) - 0.5) * 30.0;
    float ash = exp(-pow((r - uRings[i].z) / 9.0, 2.0));
    float soot = exp(-pow(r / (uRings[i].z * 1.1), 2.0));
    stone *= 1.0 - soot * 0.62 * uRings[i].w;
    stone += vec3(0.05, 0.035, 0.022) * ash * uRings[i].w;
  }

  float sun = daylight(n);
  vec3 color = stone * mix(vec3(0.62, 0.68, 0.8), vec3(1.75, 1.45, 1.12), sun);
  color *= 1.0 - 0.42 * smoothstep(0.32, 0.95, length(n - vec2(0.4, 0.42)));

  if (vScreen.y < uWall + 12.0) {
    vec3 wall = plaster(vScreen) * mix(vec3(0.75, 0.8, 0.9), vec3(1.7, 1.45, 1.15), daylight(n + vec2(0.04, 0.12)));
    float ledge = smoothstep(uWall - 1.0, uWall + 1.0, vScreen.y);
    vec3 lip_ = mix(toLinear(vec3(0.42, 0.44, 0.42)), toLinear(vec3(0.1, 0.12, 0.12)), smoothstep(uWall + 3.0, uWall + 12.0, vScreen.y));
    wall *= 1.0 - 0.4 * smoothstep(uWall - 14.0, uWall, vScreen.y);
    color = mix(wall, lip_ * (0.7 + 0.6 * mottle), ledge);
  }
  outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 180.0, 1.0);
}`

export const TOOL_SHADER = `${HEADER}
uniform float uKind;
uniform vec2 uCentre;
uniform float uScale;
uniform float uShadow;
uniform float uTurn;

float sdBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float capsule(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float cylinder(vec3 p, vec3 a, vec3 b, float r) {
  vec3 ba = b - a;
  float len = length(ba);
  vec3 axis = ba / len;
  float h = dot(p - a, axis);
  float radial = length(p - a - axis * h) - r;
  vec2 d = vec2(radial, abs(h - len * 0.5) - len * 0.5);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - 0.6;
}
vec2 pick(vec2 a, vec2 b) {
  return a.x < b.x ? a : b;
}
vec3 turn(vec3 p, float a) {
  return vec3(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y, p.z);
}

vec2 torch(vec3 p) {
  vec3 tip = vec3(-52, 34, 22);
  vec3 neck = vec3(-22, 14, 24);
  vec3 grip = vec3(2, -2, 24);
  vec3 end = vec3(62, -42, 22);
  vec2 d = vec2(cylinder(p, tip, tip + (neck - tip) * 0.3, 8.0), 2.0);
  d = pick(d, vec2(capsule(p, tip + (neck - tip) * 0.3, neck, 4.6, 4.6), 2.0));
  d = pick(d, vec2(cylinder(p, neck, grip, 10.0), 2.0));
  d = pick(d, vec2(cylinder(p, grip, end, 15.0), 3.0));
  vec3 along = normalize(end - grip);
  for (int i = 0; i < 4; i++) {
    vec3 at = grip + along * (6.0 + float(i) * 18.0);
    d = pick(d, vec2(cylinder(p, at, at + along * 4.0, 16.2), 2.0));
  }
  vec3 valve = vec3(-8, 4, 40);
  d = pick(d, vec2(capsule(p, vec3(-8, 4, 26), valve, 4.0, 4.0), 2.0));
  d = pick(d, vec2(cylinder(p, valve, valve + vec3(0, 0, 7), 11.0) - 0.5 * sin(atan(p.y - 4.0, p.x + 8.0) * 22.0), 4.0));
  d = pick(d, vec2(capsule(p, end, end + along * 30.0, 8.0, 7.0), 4.0));
  return d;
}
vec2 rag(vec3 p) {
  vec3 q = turn(p, 0.22);
  float folds = 3.4 * sin(q.x * 0.13 + 2.0 * noise(q.xy * 0.05)) * sin(q.y * 0.09 + 1.0) + 3.0 * fbm(q.xy * 0.06);
  float lower = sdBox(q - vec3(0.0, 3.0, 6.0 + folds * 0.5), vec3(46, 34, 6), 5.0);
  float upper = sdBox(turn(q - vec3(-5.0, -3.0, 15.0 + folds), -0.16), vec3(33, 27, 5.5), 5.0);
  return vec2(min(lower, upper) * 0.7, 5.0);
}
vec2 engraver(vec3 p) {
  vec3 q = turn(p - vec3(0, 0, 13), -0.62);
  vec2 d = vec2(capsule(q, vec3(-58, 0, -9), vec3(8, 0, 0), 0.8, 5.0), 6.0);
  d = pick(d, vec2(cylinder(q, vec3(8, 0, 0), vec3(20, 0, 0), 8.0), 2.0));
  float knob = length((q - vec3(42, 0, 2)) * vec3(0.72, 1.0, 1.0)) - 17.0;
  knob = max(knob, -(q.z + 8.0));
  d = pick(d, vec2(min(knob, capsule(q, vec3(20, 0, 0), vec3(34, 0, 1), 7.0, 10.0)) * 0.8, 7.0));
  return d;
}
vec2 clay(vec3 p) {
  float lumps = 9.0 * (fbm(p.xy * 0.045 + p.z * 0.02) - 0.5) + 2.0 * noise(p.xy * 0.18 + p.z * 0.1);
  float body = (length((p - vec3(0, 0, 14)) / vec3(40, 32, 24)) - 1.0) * 24.0 + lumps;
  float thumb = length(p - vec3(6, -2, 44)) - 18.0;
  return vec2(max(max(body, -thumb), -p.z) * 0.7, 8.0);
}
vec2 sink(vec3 p) {
  vec2 a = vec2(sdBox(turn(p - vec3(-4, -12, 14), 0.1), vec3(42, 14, 14), 2.0), 9.0);
  return pick(a, vec2(sdBox(turn(p - vec3(6, 20, 12), -0.14), vec3(42, 14, 12), 2.0), 9.0));
}
vec2 stone(vec3 p) {
  vec3 q = turn(p, 0.18);
  vec2 top = vec2(sdBox(q - vec3(0, 0, 25), vec3(52, 23, 7), 2.5), 10.0);
  return pick(top, vec2(sdBox(q - vec3(0, 0, 9), vec3(52, 23, 9), 2.5), 11.0));
}
vec2 dropper(vec3 p) {
  float dish = max(cylinder(p, vec3(8, 6, 0), vec3(8, 6, 14), 34.0), -cylinder(p, vec3(8, 6, 4), vec3(8, 6, 24), 29.0));
  vec2 d = vec2(dish, 12.0);
  d = pick(d, vec2(cylinder(p, vec3(8, 6, 3), vec3(8, 6, 9), 29.0), 13.0));
  d = pick(d, vec2(capsule(p, vec3(2, 4, 13), vec3(-24, -22, 34), 2.0, 4.5), 14.0));
  d = pick(d, vec2(capsule(p, vec3(-24, -22, 34), vec3(-38, -36, 42), 8.0, 9.0), 4.0));
  return d;
}
vec2 bell(vec3 p) {
  float r = length(p.xy);
  float dome = max(length((p - vec3(0, 0, 6)) / vec3(1.0, 1.0, 0.82)) - 28.0, 6.0 - p.z);
  vec2 d = vec2(dome, 1.0);
  d = pick(d, vec2(max(max(r - 33.0, p.z - 7.0), -p.z), 4.0));
  d = pick(d, vec2(cylinder(p, vec3(0, 0, 28), vec3(0, 0, 36), 3.0), 6.0));
  d = pick(d, vec2(length(p - vec3(0, 0, 38)) - 6.0, 6.0));
  return d;
}
vec2 map(vec3 world) {
  vec3 p = turn(world, uTurn);
  if (uKind < 0.5) return torch(p);
  if (uKind < 1.5) return rag(p);
  if (uKind < 2.5) return engraver(p);
  if (uKind < 3.5) return clay(p);
  if (uKind < 4.5) return sink(p);
  if (uKind < 5.5) return stone(p);
  if (uKind < 6.5) return dropper(p);
  return bell(p);
}
vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.35, -0.35);
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}
float softShadow(vec3 p) {
  float result = 1.0;
  float t = 1.5;
  for (int i = 0; i < 40; i++) {
    float h = map(p + LIGHT * t).x;
    result = min(result, 7.0 * h / t);
    t += clamp(h, 1.5, 9.0);
    if (result < 0.01 || t > 150.0) break;
  }
  return clamp(result, 0.0, 1.0);
}
vec3 studio(vec3 r) {
  float window = smoothstep(0.62, 0.74, dot(r, normalize(vec3(-0.45, -0.5, 0.72))));
  float bars = smoothstep(0.0, 0.05, abs(r.x + 0.42 - 0.2 * r.y));
  float side = smoothstep(0.7, 0.9, dot(r, normalize(vec3(0.75, 0.1, 0.45))));
  vec3 base = mix(vec3(0.13, 0.08, 0.05), vec3(0.55, 0.53, 0.5), smoothstep(-0.2, 0.7, r.z));
  return base + window * mix(0.5, 1.0, bars) * vec3(2.3, 2.45, 2.55) + side * 0.5;
}

void material(float id, vec3 p, inout vec3 n, out vec3 albedo, out float metal, out float gloss) {
  metal = 0.0;
  gloss = 0.1;
  albedo = vec3(0.2);
  if (id < 2.5) { albedo = toLinear(vec3(0.66, 0.53, 0.29)); metal = 1.0; gloss = 0.75 + 0.2 * noise(p.xy * 0.7); albedo *= 0.85 + 0.3 * noise(p.xy * 0.12); }
  else if (id < 3.5) { albedo = toLinear(vec3(0.2, 0.28, 0.33)); gloss = 0.45; albedo *= 0.85 + 0.3 * noise(p.xy * 0.4); }
  else if (id < 4.5) { albedo = vec3(0.012); gloss = 0.35; }
  else if (id < 5.5) {
    float weave = sin(p.x * 1.9) * sin(p.y * 1.9);
    float stripe = smoothstep(2.0, 0.6, abs(p.y + 0.22 * p.x - 20.0)) + smoothstep(2.0, 0.6, abs(p.y + 0.22 * p.x - 12.0));
    albedo = mix(toLinear(vec3(0.72, 0.68, 0.6)), toLinear(vec3(0.55, 0.19, 0.14)), stripe) * (0.88 + 0.12 * weave) * (0.75 + 0.5 * fbm(p.xy * 0.05));
    gloss = 0.05;
  }
  else if (id < 6.5) { albedo = vec3(0.45, 0.47, 0.49); metal = 1.0; gloss = 0.85; }
  else if (id < 7.5) { float rings = sin(length(p.yz) * 0.9 + 4.0 * noise(p.xy * 0.07)); albedo = toLinear(vec3(0.5, 0.29, 0.14)) * (0.8 + 0.25 * rings); gloss = 0.5; }
  else if (id < 8.5) { albedo = toLinear(vec3(0.56, 0.46, 0.38)) * (0.75 + 0.5 * fbm(p.xy * 0.12 + p.z * 0.1)); gloss = 0.08; }
  else if (id < 9.5) { albedo = toLinear(vec3(0.66, 0.53, 0.29)); metal = 1.0; gloss = 0.6; albedo *= 0.8 + 0.35 * noise(vec2(p.x * 0.05, p.y * 1.4)); }
  else if (id < 10.5) { albedo = toLinear(vec3(0.3, 0.31, 0.33)) * (0.6 + 0.8 * noise(p.xy * 0.9)); gloss = 0.15; }
  else if (id < 11.5) { albedo = toLinear(vec3(0.55, 0.3, 0.2)) * (0.7 + 0.6 * noise(p.xy * 0.6 + p.z)); gloss = 0.08; }
  else if (id < 12.5) { albedo = toLinear(vec3(0.82, 0.83, 0.8)); gloss = 0.85; }
  else if (id < 13.5) { albedo = toLinear(vec3(0.45, 0.55, 0.58)); gloss = 1.0; n = normalize(mix(n, vec3(0, 0, 1), 0.5)); }
  else { albedo = vec3(0.6, 0.66, 0.68); metal = 0.6; gloss = 0.95; }
}

void main() {
  vec3 origin;
  vec3 direction;
  cameraRay(vScreen, origin, direction);
  vec3 ground = origin + direction * (-origin.z / direction.z);
  vec3 base = vec3(uCentre, 0.0);
  vec3 ro = (origin - base) / uScale;
  if (uShadow > 0.5) {
    vec3 p = (ground - base) / uScale;
    float shadow = 1.0 - softShadow(p + vec3(0, 0, 0.5));
    float contact = exp(-max(map(p + vec3(0, 0, 3)).x, 0.0) / 7.0);
    float alpha = clamp(shadow * 0.55 + contact * 0.45, 0.0, 0.82) * smoothstep(0.5, 0.36, max(abs(vLocal.x - 0.5), abs(vLocal.y - 0.5)));
    outColor = vec4(vec3(0.05, 0.03, 0.02) * alpha, alpha);
    return;
  }
  float t = (-ro.z + 130.0) / direction.z;
  float nearest = 1e5;
  float nearestT = t;
  float cone = 0.75 / uScale;
  bool hit = false;
  for (int i = 0; i < 140; i++) {
    float h = map(ro + direction * t).x;
    if (h < nearest) { nearest = h; nearestT = t; }
    if (h < 0.08) { hit = true; break; }
    t += h * 0.85;
    if ((ro + direction * t).z < -1.0) break;
  }
  float coverage = hit ? 1.0 : 1.0 - smoothstep(0.0, cone, nearest);
  if (coverage <= 0.0) { outColor = vec4(0); return; }
  if (!hit) t = nearestT;
  vec3 p = ro + direction * t;
  vec3 n = normalAt(p);
  float id = map(p).y;
  vec3 albedo;
  float metal;
  float gloss;
  material(id, p, n, albedo, metal, gloss);
  float shadow = softShadow(p + n * 0.8);
  float occlusion = 1.0;
  for (int i = 1; i <= 4; i++) {
    float h = float(i) * 2.6;
    occlusion -= max(h - map(p + n * h).x, 0.0) * 0.045 / float(i);
  }
  occlusion = clamp(occlusion, 0.25, 1.0);
  float diffuse = max(dot(n, LIGHT), 0.0) * shadow;
  float sky = 0.5 + 0.5 * n.z;
  vec3 r = reflect(direction, n);
  vec3 env = studio(r);
  vec3 rough = mix(vec3(0.45, 0.42, 0.39), env, gloss);
  float fresnel = pow(1.0 - max(dot(-direction, n), 0.0), 5.0);
  vec3 dielectric = albedo * (diffuse * 1.7 + sky * 0.55 + 0.12) + env * (0.02 + 0.3 * fresnel) * gloss * gloss;
  vec3 metallic = albedo * rough * (0.75 + 0.35 * shadow) + albedo * diffuse * (1.0 - gloss) * 1.2;
  vec3 color = mix(dielectric, metallic, metal) * occlusion;
  color = color / (1.0 + color * 0.18);
  outColor = vec4(toSrgb(color) * coverage, coverage);
}`

export const SPRITE_SHADER = `${HEADER}
uniform sampler2D uImage;
uniform float uFlip;
uniform float uAlpha;
uniform float uTone;
uniform vec4 uClip;
void main() {
  if (uClip.z > 0.0 && (vScreen.x < uClip.x || vScreen.y < uClip.y || vScreen.x > uClip.x + uClip.z || vScreen.y > uClip.y + uClip.w)) discard;
  vec4 color = texture(uImage, vec2(vLocal.x, mix(vLocal.y, 1.0 - vLocal.y, uFlip)));
  outColor = vec4(color.rgb * uTone, color.a) * uAlpha;
}`

export const FLAME_SHADER = `${HEADER}
uniform vec2 uNozzle;
uniform vec2 uContact;
uniform float uTime;
uniform float uPressure;
uniform float uScale;
uniform float uFlicker;
void main() {
  vec2 axis = uContact - uNozzle;
  float len = max(length(axis), 1.0);
  vec2 dir = axis / len;
  vec2 q = vScreen - uNozzle;
  float s = dot(q, dir) / len;
  float side = dot(q, vec2(-dir.y, dir.x)) / uScale;
  float t = uTime * uFlicker;
  side += (noise(vec2(s * 7.0 - t * 19.0, 2.0)) - 0.5) * 7.0 * s * uFlicker;
  float width = 5.0 + 13.0 * pow(clamp(s, 0.0, 1.0), 1.6);
  float outer = smoothstep(1.25, 0.2, abs(side) / width) * smoothstep(-0.02, 0.07, s) * smoothstep(1.12, 0.8, s);
  float coneEnd = 0.56 + 0.08 * sin(t * 31.0);
  float coneWidth = 7.0 * max(1.0 - s / coneEnd, 0.0) + 0.001;
  float cone = smoothstep(1.2, 0.7, abs(side) / coneWidth) * step(0.0, s) * step(s, coneEnd);
  float core = smoothstep(1.0, 0.2, abs(side) / (coneWidth * 0.55)) * step(0.0, s) * step(s, coneEnd * 0.82);

  vec2 foot = (vScreen - uContact) / uScale * vec2(1.0, 1.4);
  vec2 ahead = normalize(dir * vec2(1.0, 1.4));
  float forward = dot(foot, ahead);
  float lateral = dot(foot, vec2(-ahead.y, ahead.x));
  float spread = length(foot);
  float warp = (fbm(vec2(lateral * 0.03, forward * 0.022 - t * 4.0)) - 0.5) * 70.0 * uFlicker;
  float bent = lateral + warp * smoothstep(0.0, 70.0, spread);
  vec2 skew = vec2(forward > 0.0 ? forward / (1.9 + 0.4 * sin(t * 13.0)) : forward * 1.5, bent / (1.0 + max(forward, 0.0) * 0.006));
  float body = length(skew) / (84.0 * (0.6 + 0.4 * uPressure));
  float strands = fbm(vec2(bent * 0.07, forward * 0.018 - t * 6.5));
  float sheet = smoothstep(1.35, 0.25, body);
  float lick = sheet * smoothstep(0.34, 0.68, strands + (1.0 - body) * 0.22);
  float heart = smoothstep(24.0, 2.0, spread);
  float tips = smoothstep(0.25, 0.95, body);

  vec3 blue = vec3(0.12, 0.36, 0.98);
  vec3 orange = vec3(1.0, 0.44, 0.06);
  vec3 splay = mix(blue, orange, tips);
  vec3 color = splay * (lick * 0.78 + sheet * 0.14) + vec3(0.55, 0.8, 1.0) * heart * 0.55;
  float alpha = clamp(lick * 0.72 + sheet * 0.1 + heart * 0.45, 0.0, 0.88);
  vec3 jet = mix(vec3(0.35, 0.55, 1.0), orange, smoothstep(0.82, 1.05, s) * 0.7);
  color += jet * outer * 0.62;
  alpha = clamp(alpha + outer * 0.3, 0.0, 0.85);
  float inner = cone * 0.94;
  color = color * (1.0 - inner) + mix(vec3(0.18, 0.55, 0.95), vec3(0.9, 0.99, 1.0), core) * inner;
  alpha = alpha * (1.0 - inner) + inner;
  outColor = vec4(color, alpha) * uPressure;
}`

export const GLOW_SHADER = `${HEADER}
uniform vec2 uAt;
uniform float uRadius;
uniform float uStrength;
void main() {
  float d = length((vScreen - uAt) * vec2(1.0, 1.25)) / uRadius;
  vec3 light = vec3(0.34, 0.15, 0.035) * exp(-d * d * 3.0) + vec3(0.02, 0.09, 0.26) * exp(-d * d * 16.0);
  light *= smoothstep(1.0, 0.7, max(abs(vLocal.x - 0.5), abs(vLocal.y - 0.5)) * 2.0);
  outColor = vec4(light * uStrength, 0.0);
}`

export const SHADOW_SHADER = `${HEADER}
uniform vec4 uCast;
uniform float uBlur;
uniform float uStrength;
void main() {
  vec2 halfSize = uCast.zw * 0.5;
  vec2 d = abs(vScreen - uCast.xy - halfSize) - halfSize + 8.0;
  float distance = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 8.0;
  float alpha = smoothstep(uBlur, -uBlur, distance) * uStrength;
  outColor = vec4(vec3(0.008, 0.014, 0.016) * alpha, alpha);
}`

export const NAIL_SHADER = `${HEADER}
uniform vec2 uAt;
uniform float uSize;
uniform float uHung;
uniform float uLit;
void main() {
  vec2 p = vScreen - uAt;
  float cord = abs(p.y - abs(p.x) * 0.36);
  float wire = smoothstep(1.4, 0.3, cord) * step(abs(p.x), uSize * 0.36) * uHung;
  float r = clamp(uSize * 0.055, 3.0, 7.0);
  float head = smoothstep(r + 1.0, r - 1.0, length(p));
  float under = smoothstep(r * 2.2, 0.0, length(p - vec2(3.0, 4.0))) * 0.55;
  vec3 brass = toSrgb(toLinear(vec3(0.72, 0.57, 0.29)) * (0.45 + 1.7 * max(dot(normalize(vec3(p / r, 1.0)), LIGHT), 0.0)));
  float ring = uLit * smoothstep(3.0, 0.5, abs(length(p - vec2(0.0, uSize * 0.3)) - uSize * 0.58));
  float alpha = max(wire * 0.85, under);
  vec3 color = vec3(0.03, 0.025, 0.02) * alpha;
  color = mix(color, brass, head);
  alpha = mix(alpha, 1.0, head);
  color = mix(color, vec3(0.95, 0.92, 0.84), ring);
  outColor = vec4(color, max(alpha, ring));
}`

export const ENVIRONMENT_SHADER = `${HEADER}
float box(vec2 p, vec2 centre, vec2 half_) {
  vec2 d = abs(p - centre) - half_;
  return 1.0 - smoothstep(-0.0015, 0.0025, max(d.x, d.y));
}

vec3 paint(float pick) {
  if (pick < 0.17) return vec3(0.82, 0.36, 0.07);
  if (pick < 0.34) return vec3(0.6, 0.07, 0.05);
  if (pick < 0.5) return vec3(0.9, 0.66, 0.12);
  if (pick < 0.66) return vec3(0.07, 0.3, 0.52);
  if (pick < 0.82) return vec3(0.12, 0.42, 0.3);
  return vec3(0.78, 0.7, 0.58);
}

void main() {
  vec2 e = vec2(vLocal.x * 4.0 - 2.0, vLocal.y * 2.0 - 1.0);
  float height = smoothstep(-0.76, 0.12, e.y);
  vec3 sky = mix(vec3(0.3, 0.52, 1.05), vec3(1.35, 1.42, 1.5), smoothstep(0.0, 0.62, height));
  sky = mix(sky, vec3(2.3, 1.45, 0.72), smoothstep(0.55, 1.0, height));
  float cloud = smoothstep(0.5, 0.82, fbm(e * vec2(2.4, 7.0) + 3.0));
  sky = mix(sky, vec3(2.1, 1.85, 1.6), cloud * 0.75);
  sky += vec3(2.2, 1.6, 0.8) * exp(-dot(e - vec2(0.62, -0.14), e - vec2(0.62, -0.14)) / 0.006);
  vec3 color = sky;

  float shore = 0.13;
  float far = shore - 0.035 - 0.02 * fbm(vec2(e.x * 5.0, 2.0));
  color = mix(color, vec3(0.5, 0.56, 0.66), smoothstep(far - 0.003, far + 0.003, e.y));
  float lot = floor(e.x * 17.0);
  float tall = 0.04 + pow(hash(vec2(lot, 8.0)), 2.0) * 0.2 * smoothstep(0.1, 0.45, abs(e.x + 0.2) - 0.25);
  float tower = box(vec2(fract(e.x * 17.0), e.y), vec2(0.5, shore - tall * 0.5), vec2(0.36, tall * 0.5)) * step(0.45, hash(vec2(lot, 3.0)));
  vec3 concrete = mix(vec3(0.34, 0.34, 0.4), vec3(0.8, 0.62, 0.45), hash(vec2(lot, 4.0)));
  concrete *= 0.75 + 0.35 * step(0.5, fract(e.y * 70.0)) + 0.9 * step(0.82, hash(floor(e * vec2(120.0, 70.0))));
  color = mix(color, concrete, tower);

  float hill = 0.36 * exp(-pow((e.x + 0.22) / 0.36, 2.0)) + 0.012 * fbm(vec2(e.x * 30.0, 1.0));
  float top = shore - hill;
  float onHill = smoothstep(-0.002, 0.002, e.y - top) * step(e.y, shore) * step(0.02, hill);
  vec3 green = vec3(0.06, 0.15, 0.07) * (0.6 + 1.0 * fbm(e * 60.0));
  color = mix(color, green, onHill);
  for (int row = 0; row < 7; row++) {
    float f = float(row);
    float y = shore - 0.022 - f * 0.043;
    float shift = hash(vec2(f, 5.0));
    float column = floor(e.x * 24.0 + shift);
    vec2 h = vec2(hash(vec2(column, f)), hash(vec2(column, f + 30.0)));
    vec2 centre = vec2((column + 0.5 - shift) / 24.0, y - h.y * 0.012);
    if (h.x > 0.93 || centre.y - 0.02 < shore - 0.36 * exp(-pow((centre.x + 0.22) / 0.36, 2.0))) continue;
    float wall = box(e, centre, vec2(0.017, 0.017));
    float roof = box(e, centre - vec2(0.0, 0.021), vec2(0.021, 0.006));
    float pane = box(e, centre + vec2(-0.007, 0.0), vec2(0.0038, 0.007)) + box(e, centre + vec2(0.007, 0.0), vec2(0.0038, 0.007));
    color = mix(color, paint(h.y) * (1.25 - 0.3 * step(centre.x, e.x)), wall);
    color = mix(color, mix(vec3(0.1, 0.05, 0.04), vec3(1.9, 1.1, 0.35), step(0.62, hash(vec2(column, f + 60.0)))), pane * wall);
    color = mix(color, vec3(0.3, 0.09, 0.05), roof);
  }

  float cx = -0.22;
  float foot = shore - 0.34;
  float rise = clamp((foot - e.y) / 0.2, 0.0, 1.0);
  float shaft = box(e, vec2(cx, foot - 0.1), vec2(mix(0.034, 0.023, rise), 0.102));
  float band = step(0.5, fract((foot - e.y) * 14.0));
  color = mix(color, mix(vec3(1.7, 1.65, 1.55), vec3(0.04, 0.2, 0.62), band) * (1.15 - 0.45 * step(cx + 0.006, e.x)), shaft);
  color = mix(color, vec3(0.06, 0.06, 0.08), box(e, vec2(cx, foot - 0.208), vec2(0.04, 0.006)));
  color = mix(color, vec3(3.0, 2.3, 0.9), box(e, vec2(cx, foot - 0.238), vec2(0.019, 0.024)));
  float cap = 1.0 - smoothstep(0.029, 0.032, length((e - vec2(cx, foot - 0.262)) * vec2(1.0, 1.25)));
  color = mix(color, vec3(0.05, 0.07, 0.16), cap * step(e.y, foot - 0.262));
  color = mix(color, vec3(0.05), box(e, vec2(cx, foot - 0.295), vec2(0.003, 0.014)));

  if (e.y > shore) {
    float deep = (e.y - shore) / 0.27;
    float ripple = noise(vec2(e.x * 14.0, e.y * 130.0)) - 0.5;
    vec3 water = mix(vec3(1.25, 0.9, 0.55), vec3(0.3, 0.27, 0.26), smoothstep(0.0, 0.75, deep));
    water *= 1.0 + ripple * 1.3;
    water = mix(water, vec3(0.16, 0.13, 0.12), exp(-pow((e.x + 0.22) / 0.3, 2.0)) * smoothstep(0.8, 0.0, deep) * (0.6 + ripple));
    water += vec3(2.4, 1.6, 0.7) * exp(-pow((e.x - 0.62) / 0.07, 2.0)) * smoothstep(0.1, 0.5, ripple);
    color = water;
  }

  float pane = abs(fract(e.x * 0.75 + 0.06) - 0.5) / 0.75;
  float bars = 1.0 - smoothstep(0.008, 0.011, 0.6667 - pane);
  bars = max(bars, 1.0 - smoothstep(0.009, 0.012, abs(e.y + 0.55)));
  vec3 frame = vec3(0.3, 0.19, 0.12);
  color = mix(color, frame, clamp(bars, 0.0, 1.0));
  vec3 indoors = mix(vec3(0.16, 0.2, 0.24), vec3(0.07, 0.05, 0.04), smoothstep(0.4, 1.0, abs(e.y))) * (0.75 + 0.5 * fbm(e * 4.0));
  color = mix(color, indoors, max(1.0 - smoothstep(-0.772, -0.768, e.y), smoothstep(0.398, 0.402, e.y)));
  color = mix(color, frame * 1.6, box(e, vec2(e.x, -0.775), vec2(1.0, 0.022)));
  color = mix(color, vec3(0.9, 0.62, 0.38), box(e, vec2(e.x, 0.418), vec2(1.0, 0.018)));
  outColor = vec4(color / 3.0, 1.0);
}`

export const VIEW_SHADER = `${HEADER}
uniform sampler2D uImage;
void main() {
  vec2 p = (vScreen - uCamera.xy * 0.5) / max(uCamera.x, uCamera.y);
  vec2 e = p * vec2(1.7, 1.7) + vec2(0.42, -0.14);
  vec3 color = textureLod(uImage, vec2(e.x * 0.25 + 0.5, 0.5 - e.y * 0.5), 2.2).rgb * 3.0;
  color *= 0.2 * (1.0 - 0.6 * smoothstep(0.2, 0.75, length(p)));
  outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 180.0, 1.0);
}`
