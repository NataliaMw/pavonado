import { HEADER } from './common'

export const BENCH_SHADER = `${HEADER}
uniform vec4 uSlab;
uniform float uDepth;
uniform vec4 uRings[3];
uniform float uUnit;
uniform float uWall;

float box(vec2 p, vec2 half_, float r) {
  vec2 d = abs(p) - half_ + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

float grainHeight(vec2 p) {
  float warp = fbm(p * vec2(0.004, 0.016)) * 26.0 + fbm(p * vec2(0.012, 0.05)) * 5.0;
  float rings = sin((p.y + warp * 2.4) * 0.19);
  float pores = noise(vec2(p.x * 0.09, p.y * 0.9));
  return rings * 0.5 + pores * 0.5;
}

float cuts(vec2 p) {
  float depth = 0.0;
  for (int i = 0; i < 46; i++) {
    float f = float(i);
    vec2 a = vec2(hash(vec2(f, 1.0)), hash(vec2(f, 2.0))) * uCamera.xy / uUnit;
    float turn = (hash(vec2(f, 3.0)) - 0.5) * 1.3;
    float size = 12.0 + pow(hash(vec2(f, 4.0)), 3.0) * 150.0;
    vec2 dir = vec2(cos(turn), sin(turn));
    vec2 q = p - a;
    float s = clamp(dot(q, dir), 0.0, size);
    float taper = sin(3.14159 * s / size);
    depth = max(depth, smoothstep(1.5 * taper + 0.2, 0.0, length(q - dir * s)) * taper);
  }
  return depth;
}

vec3 wall(vec2 p) {
  float plaster = fbm(p * 0.02) * 0.5 + fbm(p * 0.19) * 0.25;
  vec3 color = toLinear(vec3(0.79, 0.765, 0.72)) * (0.82 + 0.36 * plaster);
  vec2 n = p / (uCamera.xy / uUnit);
  float daylight = smoothstep(1.25, 0.0, length(n - vec2(0.12, -0.05)));
  return color * (0.72 + 0.55 * daylight);
}

void main() {
  vec3 origin;
  vec3 direction;
  cameraRay(vScreen, origin, direction);
  vec3 world = origin + direction * (-origin.z / direction.z);
  vec2 p = world.xy / uUnit;
  if (uWall > 0.5) {
    outColor = vec4(toSrgb(wall(p)) + (hash(vScreen) - 0.5) / 160.0, 1.0);
    return;
  }
  float plankHeight = 214.0;
  float plank = floor((p.y + 70.0) / plankHeight);
  vec2 wood = p + vec2(hash(vec2(plank, 5.0)) * 900.0, plank * 77.0);
  float grain = grainHeight(wood);
  float tone = 0.82 + 0.34 * hash(vec2(plank, 2.0));
  vec3 base = toLinear(vec3(0.42, 0.29, 0.188));
  vec3 color = base * tone * (0.78 + 0.45 * grain) * (0.8 + 0.4 * fbm(wood * vec2(0.008, 0.03)));
  float knot = length((mod(wood, vec2(620.0, 390.0)) - vec2(310.0, 195.0)) * vec2(0.45, 1.0));
  color *= mix(0.42, 1.0, smoothstep(3.0, 13.0 + 8.0 * noise(wood * 0.07), knot));
  float seam = abs(mod(p.y + 70.0, plankHeight) - plankHeight * 0.5) - plankHeight * 0.5;
  color *= mix(0.28, 1.0, smoothstep(0.4, 2.4, -seam));
  color += base * smoothstep(2.4, 4.6, -seam) * smoothstep(6.5, 4.6, -seam) * 0.5;

  float cut = cuts(p);
  float lip = cuts(p - LIGHT.xy * 1.7);
  color *= 1.0 - cut * 0.55;
  color += base * max(lip - cut, 0.0) * 1.3;

  for (int i = 0; i < 3; i++) {
    if (uRings[i].z <= 0.0) continue;
    vec2 q = p - uRings[i].xy;
    float r = length(q) + (fbm(q * 0.07 + float(i) * 9.0) - 0.5) * 17.0;
    float ring = exp(-pow((r - uRings[i].z) / 6.0, 2.0));
    float soot = exp(-pow(r / uRings[i].z, 2.0));
    color *= 1.0 - (ring * 0.62 + soot * 0.3) * uRings[i].w;
  }

  float sheen = smoothstep(0.62, 0.92, noise(wood * vec2(0.01, 0.06) + 3.0));
  vec3 lamp = vec3(1.05, 1.08, 1.12);
  vec2 n = world.xy / uCamera.xy;
  vec2 w = n - vec2(0.3, 0.3);
  w = vec2(w.x - w.y * 0.42, w.y + w.x * 0.16);
  float pane = smoothstep(0.05, -0.02, max(abs(w.x) - 0.37, abs(w.y) - 0.52));
  float bars = smoothstep(0.004, 0.02, abs(w.x + 0.02)) * smoothstep(0.004, 0.022, abs(w.y - 0.06));
  float sun = pane * mix(0.45, 1.0, bars);
  color *= mix(vec3(0.72, 0.69, 0.68), lamp * 1.45, sun);
  color += sheen * 0.014 * (0.5 + sun);
  color *= 1.0 - 0.3 * smoothstep(0.35, 0.95, length(n - vec2(0.35, 0.35)));

  if (uSlab.z > 0.0) {
    vec2 halfSize = uSlab.zw * 0.5;
    vec2 centre = uSlab.xy + halfSize;
    vec2 cast_ = world.xy + LIGHT.xy / LIGHT.z * uDepth * 1.5;
    float shadow = smoothstep(14.0 * uUnit, -6.0 * uUnit, box(cast_ - centre, halfSize, 8.0));
    float contact = exp(-max(box(world.xy - centre, halfSize, 8.0), 0.0) / (7.0 * uUnit));
    color *= 1.0 - shadow * 0.5;
    color *= 1.0 - contact * 0.3;
    vec3 face = origin + direction * ((uDepth - origin.z) / direction.z);
    float top = box(face.xy - centre, halfSize, min(uSlab.z, uSlab.w) * 0.018);
    float side = box(world.xy - centre, halfSize, 6.0);
    float solid = step(min(top, side), 0.0);
    vec2 s = face.xy / uUnit;
    float brushed = noise(vec2(s.x * 0.04, s.y * 1.6));
    vec3 steel = toLinear(vec3(0.36, 0.38, 0.39)) * (0.75 + 0.5 * brushed) * (world.y > centre.y ? 1.0 : 1.5);
    color = mix(color, steel, solid);
  }
  outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 180.0, 1.0);
}`

export const TOOL_SHADER = `${HEADER}
uniform float uKind;
uniform vec2 uCentre;
uniform float uScale;
uniform float uShadow;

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
vec2 map(vec3 p) {
  if (uKind < 0.5) return torch(p);
  if (uKind < 1.5) return rag(p);
  if (uKind < 2.5) return engraver(p);
  if (uKind < 3.5) return clay(p);
  if (uKind < 4.5) return sink(p);
  if (uKind < 5.5) return stone(p);
  return dropper(p);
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
void main() {
  outColor = texture(uImage, vec2(vLocal.x, mix(vLocal.y, 1.0 - vLocal.y, uFlip))) * uAlpha;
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
  side += (noise(vec2(s * 7.0 - uTime * 19.0, 2.0)) - 0.5) * 4.0 * s * uFlicker;
  float width = 5.0 + 9.0 * sin(clamp(s, 0.0, 1.0) * 2.4);
  float outer = smoothstep(1.15, 0.35, abs(side) / width) * smoothstep(-0.02, 0.07, s) * smoothstep(1.08, 0.75, s);
  float coneEnd = 0.5 + 0.07 * sin(uTime * 31.0) * uFlicker;
  float coneWidth = 6.2 * max(1.0 - s / coneEnd, 0.0) + 0.001;
  float cone = smoothstep(1.2, 0.7, abs(side) / coneWidth) * step(0.0, s) * step(s, coneEnd);
  float core = smoothstep(1.0, 0.2, abs(side) / (coneWidth * 0.55)) * step(0.0, s) * step(s, coneEnd * 0.8);
  vec2 foot = (vScreen - uContact) / uScale;
  float ragged = noise(vec2(atan(foot.y, foot.x) * 3.0, uTime * 13.0)) * 6.0 * uFlicker;
  float spread = length(foot * vec2(1.0, 1.55));
  float splash = smoothstep(27.0 + ragged, 9.0, spread) * smoothstep(3.0, 15.0, spread) + 0.45 * smoothstep(14.0, 3.0, spread);
  vec3 blue = vec3(0.227, 0.482, 0.835);
  float alpha = clamp(outer * 0.46 + splash * 0.55, 0.0, 0.8);
  vec3 color = mix(vec3(0.42, 0.58, 0.82), blue, smoothstep(0.2, 0.9, outer)) * alpha;
  float inner = cone * 0.92;
  color = color * (1.0 - inner) + mix(blue, vec3(0.82, 0.95, 1.0), core) * inner;
  alpha = alpha * (1.0 - inner) + inner;
  outColor = vec4(color, alpha) * uPressure;
}`

export const ENVIRONMENT_SHADER = `${HEADER}
void main() {
  vec2 w = (vec2(vLocal.x, 1.0 - vLocal.y) - 0.5) * 3.0;
  w.x += w.y * 0.16;
  vec2 half_ = vec2(0.29, 0.38);
  float soft = 0.005;
  vec2 d = abs(w) - half_;
  float inside = 1.0 - smoothstep(-soft, soft, max(d.x, d.y));
  float frame = (1.0 - smoothstep(-soft, soft, max(d.x, d.y) - 0.035)) - inside;
  float mullion = 1.0 - smoothstep(0.009, 0.009 + soft, abs(w.x));
  mullion = max(mullion, 1.0 - smoothstep(0.008, 0.008 + soft, abs(w.y + 0.12)));
  mullion = max(mullion, 1.0 - smoothstep(0.006, 0.006 + soft, abs(w.y - 0.2)));
  float height = (w.y + half_.y) / (2.0 * half_.y);
  vec3 sky = vec3(0.815, 0.855, 0.871) * (1.95 - 0.38 * height);
  float roofs = 0.23 + 0.05 * step(0.5, noise(vec2(w.x * 11.0, 3.0))) + 0.07 * noise(vec2(w.x * 27.0, 9.0));
  float tree = smoothstep(0.02, -0.02, length((w - vec2(-0.23, 0.23)) * vec2(1.0, 0.8)) - 0.11 - 0.07 * fbm(w * 22.0));
  sky = mix(sky, vec3(0.42, 0.44, 0.45), smoothstep(roofs - 0.006, roofs + 0.006, w.y) * 0.8);
  sky = mix(sky, vec3(0.3, 0.37, 0.27), tree * 0.85);
  vec3 wall = mix(vec3(0.95, 0.93, 0.9), vec3(0.6, 0.55, 0.5), smoothstep(-0.7, 0.8, w.x * 0.6 + w.y));
  wall *= 0.93 + 0.14 * fbm(w * 3.0 + 4.0);
  vec3 color = mix(wall, vec3(0.2, 0.15, 0.11), frame);
  color = mix(color, sky, inside);
  outColor = vec4(mix(color, vec3(0.26, 0.2, 0.15), mullion * inside) * 0.5, 1.0);
}`

export const FITTING_SHADER = `${HEADER}
uniform vec4 uCell;
uniform float uHung;
void main() {
  vec2 halfSize = uCell.zw * 0.5;
  vec2 p = vScreen - uCell.xy - halfSize;
  vec2 cast_ = abs(p + LIGHT.xy * uCell.w * 0.075) - halfSize;
  float shadow = smoothstep(uCell.w * 0.07, -uCell.w * 0.04, max(cast_.x, cast_.y)) * 0.42;
  vec2 nail = p - vec2(0.0, -halfSize.y - uCell.w * 0.085);
  float cord = abs(p.y - (-halfSize.y - uCell.w * 0.085 + abs(p.x) * 0.3));
  float wire = smoothstep(1.4, 0.4, cord) * step(abs(p.x), uCell.w * 0.3) * step(p.y, -halfSize.y);
  float head = smoothstep(uCell.w * 0.028 + 1.0, uCell.w * 0.028 - 1.0, length(nail));
  float under = smoothstep(uCell.w * 0.05, 0.0, length(nail - vec2(3.0, 4.0))) * 0.4;
  vec3 brass = toLinear(vec3(0.66, 0.53, 0.29)) * (0.55 + 1.5 * max(dot(normalize(vec3(nail / (uCell.w * 0.03), 1.0)), LIGHT), 0.0));
  float alpha = max(max(shadow, wire * 0.8) * uHung, under);
  vec3 color = vec3(0.04, 0.03, 0.02) * alpha;
  color = mix(color, toSrgb(brass), head);
  outColor = vec4(color, mix(alpha, 1.0, head));
}`
