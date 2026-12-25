import { HEADER } from './common'

export const PLATE_SHADER = `${HEADER}
uniform vec4 uPlate;
uniform float uDepth;
uniform vec2 uCells;
uniform vec2 uTilt;
uniform vec2 uWindow;
uniform vec3 uBare;
uniform vec4 uDrop;
uniform float uTime;
uniform float uThermal;
uniform float uPixel;
uniform sampler2D uThickness;
uniform sampler2D uRise;
uniform sampler2D uCover;
uniform sampler2D uGrain;
uniform sampler2D uTint;
uniform sampler2D uRoom;

vec3 room(vec2 q) {
  vec2 w = (q - uWindow) / max(uPlate.z, uPlate.w);
  return texture(uRoom, w / 3.0 + 0.5).rgb * 2.0;
}

vec4 coverAt(vec2 uv) {
  return texture(uCover, uv);
}

float grooveAt(vec2 uv, vec2 texel) {
  float sum = coverAt(uv).r * 4.0;
  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i < 2 ? 1.0 : -1.0, (i & 1) == 0 ? 1.0 : -1.0);
    vec2 side = i < 2 ? vec2(i == 0 ? 1.0 : -1.0, 0.0) : vec2(0.0, i == 2 ? 1.0 : -1.0);
    sum += coverAt(uv + corner * texel * 1.3).r + coverAt(uv + side * texel * 2.0).r * 2.0;
  }
  return sum / 16.0;
}

void main() {
  vec3 origin;
  vec3 direction;
  cameraRay(vScreen, origin, direction);
  float t = (uDepth - origin.z) / direction.z;
  vec3 world = origin + direction * t;
  vec2 local = world.xy - uPlate.xy;
  vec2 halfSize = uPlate.zw * 0.5;
  float radius = min(uPlate.z, uPlate.w) * 0.018;
  vec2 d = abs(local - halfSize) - halfSize + radius;
  float outline = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - radius;
  float alpha = 1.0 - smoothstep(-uPixel, uPixel, outline);
  if (alpha <= 0.0) discard;
  vec2 uv = local / uPlate.zw;
  vec2 texel = 1.0 / uCells;
  vec2 cell = uv * uCells;

  float angle = texture(uGrain, uv).r * 3.14159265;
  vec2 along = vec2(cos(angle), sin(angle));
  vec2 across = vec2(-along.y, along.x);
  vec2 g = vec2(dot(local, along), dot(local, across)) * (900.0 / max(uPlate.z, uPlate.w));
  float line = noise(vec2(g.x * 0.012, g.y * 1.35)) - 0.5;
  float fine = noise(vec2(g.x * 0.05 + 31.0, g.y * 3.1)) - 0.5;
  float wide = noise(vec2(g.x * 0.004 + 7.0, g.y * 0.14)) - 0.5;
  float scratch = line * 0.7 + fine * 0.3;

  vec4 cover = coverAt(uv);
  float nearGroove = cover.r;
  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i < 2 ? 1.0 : -1.0, (i & 1) == 0 ? 1.0 : -1.0);
    nearGroove += coverAt(uv + corner * texel * 3.0).r;
  }
  float groove = 0.0;
  vec2 gradient = vec2(0.0);
  if (nearGroove > 0.0) {
    vec2 o = texel * 1.6;
    groove = grooveAt(uv, texel);
    gradient = vec2(
      grooveAt(uv + vec2(o.x, 0), texel) - grooveAt(uv - vec2(o.x, 0), texel),
      grooveAt(uv + vec2(0, o.y), texel) - grooveAt(uv - vec2(0, o.y), texel));
  }
  float clay = cover.g + cover.a;
  float brass = cover.b;

  vec2 slope = across * (scratch * 0.008 + wide * 0.01) + gradient * 0.6;
  slope += uTilt * 0.14;
  vec2 bulge = (local - halfSize) / max(uPlate.z, uPlate.w);
  slope += bulge * (0.02 + 0.09 * dot(bulge, bulge));
  vec3 normal = normalize(vec3(slope, 1.0));
  vec3 bounced = reflect(direction, normal);
  float unit = max(uPlate.z, uPlate.w);
  float lift = unit * 1.1;
  vec2 q = world.xy + bounced.xy / max(bounced.z, 0.3) * lift;
  vec3 environment = room(q) * 0.44;
  for (int i = 1; i <= 3; i++) {
    float reach = unit * 0.008 * float(i);
    environment += (room(q + across * reach) + room(q - across * reach)) * (0.14 - 0.035 * float(i - 1));
  }
  environment /= 0.44 + 2.0 * (0.14 + 0.105 + 0.07);
  float streak = room(q + across * unit * 0.09).b;

  float thickness = texture(uThickness, uv).r;
  vec3 tint = texture(uTint, vec2(thickness / 200.0 * (255.0 / 256.0) + 0.5 / 256.0, 0.5)).rgb;
  vec3 metal = uBare * tint;
  vec3 color = metal * environment * (1.0 + scratch * 0.3 + wide * 0.16);
  color += streak * max(scratch, 0.0) * 0.07 * (0.4 + 0.6 * tint);
  float glint = step(0.93, noise(vec2(g.x * 0.02 + 3.0, g.y * 0.8)));
  color += glint * 0.045 * environment;

  float lit = dot(normalize(gradient + 1e-5), -LIGHT.xy);
  float edge = smoothstep(0.02, 0.3, length(gradient));
  color = mix(color, uBare * environment * vec3(0.4, 0.4, 0.41), smoothstep(0.35, 0.75, groove));
  color += edge * max(lit, 0.0) * 0.3 * uBare;
  color *= 1.0 - edge * max(-lit, 0.0) * 0.55;

  vec2 away = LIGHT.xy * texel;
  float thrown = max(coverAt(uv + away * 9.0).b + coverAt(uv + away * 16.0).b - brass * 2.0, 0.0) * 0.5;
  thrown += max(coverAt(uv + away * 6.0).g + coverAt(uv + away * 6.0).a - clay, 0.0) * 0.45;
  color *= 1.0 - min(thrown, 1.0) * 0.5;

  if (brass > 0.01) {
    float bevel = 0.0;
    for (int i = 1; i <= 3; i++) {
      float reach = float(i) * 2.2;
      bevel += coverAt(uv - away * reach).b - coverAt(uv + away * reach).b;
    }
    vec3 gold = toLinear(vec3(0.659, 0.529, 0.29));
    vec2 b = local * (600.0 / unit);
    float brushed = noise(vec2(b.x * 0.03, b.y * 1.1)) - 0.5;
    vec3 block = gold * (0.5 + 0.55 * environment + 0.5 * room(q - vec2(unit * 0.2)).g * smoothstep(0.3, 0.7, noise(vec2(b.x * 0.012, 2.0)))) * (1.0 + brushed * 0.35);
    block *= 1.0 - bevel * 0.22;
    block += vec3(0.3, 0.24, 0.12) * max(-bevel - 0.5, 0.0);
    color = mix(color, block, smoothstep(0.35, 0.65, brass));
  }

  if (clay > 0.01) {
    vec2 m = local * (520.0 / unit);
    float lumps = fbm(m * 0.09);
    float around = 0.0;
    float beyond = 0.0;
    for (int i = 1; i <= 3; i++) {
      vec2 step_ = away * float(i) * 2.4 + (lumps - 0.5) * texel * 6.0;
      around += coverAt(uv + step_).g + coverAt(uv + step_).a;
      beyond += coverAt(uv - step_).g + coverAt(uv - step_).a;
    }
    vec3 mud = toLinear(vec3(0.56, 0.46, 0.38)) * (0.55 + 0.75 * lumps) * (0.9 + 0.2 * noise(m * 0.8));
    mud *= 1.0 + clamp((around - beyond) * 0.28, -0.55, 0.45);
    if (cover.a > 0.1) {
      vec2 p = m * 0.085 + fbm(m * 0.05) * 1.3;
      vec2 base = floor(p);
      float first = 9.0;
      float second = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 c = base + vec2(x, y);
        float dist = length(c + vec2(hash(c), hash(c + 9.7)) - p);
        if (dist < first) { second = first; first = dist; } else second = min(second, dist);
      }
      mud = mix(mud * 1.2, mud * 0.25, (1.0 - smoothstep(0.0, 0.09, second - first)) * min(cover.a * 3.0, 1.0));
    }
    float ragged = smoothstep(0.38, 0.62, clay + (fbm(m * 0.3) - 0.5) * 0.5);
    color = mix(color, mud, ragged);
  }

  float celsius = 22.0 + texture(uRise, uv).r;
  float glow = smoothstep(372.0, 394.0, celsius);
  color = mix(color, vec3(0.42, 0.045, 0.006) * (0.85 + 0.3 * noise(local * 0.08 + uTime * 0.6)), glow * 0.82);
  if (uThermal > 0.0) {
    float heat = clamp((celsius - 30.0) / 320.0, 0.0, 1.0);
    vec3 warm = mix(vec3(0.5, 0.02, 0.0), vec3(1.0, 0.52, 0.08), smoothstep(0.3, 0.9, heat));
    color = mix(color * (1.0 - 0.25 * uThermal), warm, smoothstep(0.02, 0.75, heat) * 0.78 * uThermal);
  }

  if (uDrop.z > 0.5) {
    vec2 rel = local - uDrop.xy;
    vec2 wobble = 1.0 + uDrop.w * 0.18 * vec2(sin(uTime * 41.0), cos(uTime * 37.0));
    float r = length(rel * wobble) / uDrop.z;
    float shadow = smoothstep(1.35, 0.8, length(rel - uDrop.z * 0.35) / uDrop.z);
    color *= 1.0 - shadow * 0.3 * step(1.0, r);
    float inside = 1.0 - smoothstep(1.0 - uPixel / uDrop.z, 1.0 + uPixel / uDrop.z, r);
    if (inside > 0.0) {
      vec3 n = normalize(vec3(rel / uDrop.z, sqrt(max(1.0 - r * r, 0.04))));
      float focus = smoothstep(0.9, 0.2, length(rel / uDrop.z - vec2(0.3, 0.36)));
      vec3 water = color * (1.0 - 0.55 * pow(r, 4.0)) + metal * focus * 0.65;
      water += vec3(1.6) * smoothstep(0.93, 0.985, dot(n, normalize(vec3(-0.45, -0.55, 0.7))));
      color = mix(color, water, inside);
    }
  }

  color = color / (1.0 + max(color - 0.85, 0.0) * 0.75);
  float bevel = smoothstep(-radius * 0.55, 0.0, outline);
  float facing = dot(normalize(local - halfSize), LIGHT.xy);
  color = mix(color, uBare * (0.55 + 1.1 * max(facing, -0.2)), bevel * 0.85);
  outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 255.0, 1.0) * alpha;
}`
