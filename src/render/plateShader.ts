import { HEADER } from './common'

export const PLATE_SHADER = `${HEADER}
uniform vec4 uPlate;
uniform float uDepth;
uniform vec2 uCells;
uniform vec3 uLight;
uniform vec3 uBare;
uniform vec4 uDrop;
uniform vec3 uFlame;
uniform float uTime;
uniform float uThermal;
uniform float uReplay;
uniform float uDim;
uniform float uPixel;
uniform sampler2D uThickness;
uniform sampler2D uRise;
uniform sampler2D uCover;
uniform sampler2D uGrain;
uniform sampler2D uTint;
uniform sampler2D uRoom;
uniform sampler2D uOrder;

vec3 brushing(vec2 local, float angle, float unit) {
  vec2 along = vec2(cos(angle), sin(angle));
  vec2 g = vec2(dot(local, along), dot(local, vec2(-along.y, along.x))) * (900.0 / unit);
  return vec3(noise(vec2(g.x * 0.012, g.y * 0.9)), noise(vec2(g.x * 0.05 + 31.0, g.y * 2.1)), noise(vec2(g.x * 0.004 + 7.0, g.y * 0.12))) - 0.5;
}

vec3 room(vec2 e, float lod) {
  return textureLod(uRoom, vec2(e.x * 0.25 + 0.5, 0.5 - e.y * 0.5), lod).rgb * 3.0;
}

vec4 coverAt(vec2 uv) {
  return textureLod(uCover, uv, 0.0);
}

float grooveAt(vec2 uv) {
  return textureLod(uCover, uv, 1.7).r;
}

float outlineAt(vec2 local, vec2 halfSize, float radius) {
  vec2 d = abs(local - halfSize) - halfSize + radius;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - radius;
}

void main() {
  vec3 origin;
  vec3 direction;
  cameraRay(vScreen, origin, direction);
  vec3 world = origin + direction * ((uDepth - origin.z) / direction.z);
  vec2 local = world.xy - uPlate.xy;
  vec2 halfSize = uPlate.zw * 0.5;
  float unit = max(uPlate.z, uPlate.w);
  float radius = min(uPlate.z, uPlate.w) * 0.016;
  float outline = outlineAt(local, halfSize, radius);
  float alpha = 1.0 - smoothstep(-uPixel, uPixel, outline);

  if (alpha < 1.0 && uDepth > 0.0) {
    vec3 base = origin + direction * (-origin.z / direction.z);
    float deep = 1.0;
    vec3 point = world;
    for (int i = 1; i <= 6; i++) {
      float z = uDepth * (1.0 - float(i) / 6.0);
      point = origin + direction * ((z - origin.z) / direction.z);
      if (outlineAt(point.xy - uPlate.xy, halfSize, radius) <= 0.0) { deep = float(i) / 6.0; break; }
    }
    float under = outlineAt(base.xy - uPlate.xy, halfSize, radius);
    float solid = 1.0 - smoothstep(-uPixel, uPixel, min(under, outlineAt(point.xy - uPlate.xy, halfSize, radius)));
    if (alpha <= 0.0 && solid <= 0.0) discard;
    vec2 at = base.xy - uPlate.xy;
    float brushed = noise(vec2(at.x * 0.9, at.y * 0.05)) * 0.5 + noise(vec2(at.x * 0.02, at.y * 1.3)) * 0.5;
    vec3 side = room(vec2((at.x - halfSize.x) / unit * 1.5 + uLight.x, 0.1 + deep * 0.5), 4.0) * uBare * (0.3 + 0.5 * brushed);
    side += vec3(0.5, 0.52, 0.55) * smoothstep(0.3, 0.0, deep) + vec3(0.03);
    side *= 1.0 - 0.3 * uDim;
    if (alpha <= 0.0) {
      outColor = vec4(toSrgb(side), 1.0) * solid;
      return;
    }
  }
  if (alpha <= 0.0) discard;

  float flame = 0.0;
  vec2 fromFlame = local - uFlame.xy;
  if (uFlame.z > 0.0) {
    flame = uFlame.z;
    float near = exp(-dot(fromFlame, fromFlame) / (unit * unit * 0.022));
    local += (vec2(noise(local * 0.045 + uTime * vec2(3.0, 11.0)), noise(local * 0.045 - uTime * vec2(7.0, 9.0))) - 0.5) * 7.0 * near * flame;
  }

  vec2 uv = local / uPlate.zw;
  vec2 texel = 1.0 / uCells;
  vec2 p = (local - halfSize) / unit;

  vec3 stored = texture(uGrain, uv).rgb;
  float ground = smoothstep(0.0, 1.0, stored.b);
  float angle = 0.5 * atan(stored.g - 0.5, stored.r - 0.5);
  vec2 along = vec2(cos(angle), sin(angle));
  vec2 across = vec2(-along.y, along.x);
  float sector = angle / 0.3926991;
  float blend = smoothstep(0.0, 1.0, fract(sector));
  vec3 brush = ground > 0.001
    ? mix(brushing(local, floor(sector) * 0.3926991, unit), brushing(local, ceil(sector) * 0.3926991, unit), blend)
    : brushing(local, 0.0, unit);
  vec2 g = vec2(dot(local, along), dot(local, across)) * (900.0 / unit);
  float wide = brush.z;
  float scratch = (brush.x * 0.65 + brush.y * 0.35) * (1.0 + ground * 0.35);

  vec4 cover = coverAt(uv);
  float groove = textureLod(uCover, uv, 0.8).r;
  vec2 gradient = vec2(0.0);
  if (textureLod(uCover, uv, 3.0).r > 0.001) {
    vec2 o = texel * 2.6;
    gradient = vec2(grooveAt(uv + vec2(o.x, 0)) - grooveAt(uv - vec2(o.x, 0)), grooveAt(uv + vec2(0, o.y)) - grooveAt(uv - vec2(0, o.y)));
  }
  float clay = cover.g + cover.a;
  float brass = cover.b;

  float thickness = texture(uThickness, uv).r;
  float front = 0.0;
  if (uReplay >= 0.0) {
    float born = texture(uOrder, uv).r;
    float since = uReplay - born;
    thickness *= smoothstep(0.0, 0.11, since);
    if (born > 0.0) front = exp(-pow((since - 0.02) / 0.035, 2.0));
  }
  vec3 tint = texture(uTint, vec2(thickness / 200.0 * (255.0 / 256.0) + 0.5 / 256.0, 0.5)).rgb;
  vec3 metal = uBare * tint;
  float painted = smoothstep(40.0, 85.0, thickness);

  vec2 e = vec2(p.x * 1.5, p.y * 0.9) + uLight.xy;
  e += (p * dot(p, p)) * 0.35;
  e += across * (scratch * 0.05 + wide * 0.05) + along * wide * 0.004 - gradient * 0.45;
  float soft = 0.6 + ground * 0.8;
  vec3 mirror = room(e, soft) * 0.34;
  for (int i = 1; i <= 3; i++) {
    vec2 reach = across * 0.014 * float(i * i) * (1.0 + ground * 0.6);
    mirror += (room(e + reach, soft + 0.6 * float(i)) + room(e - reach, soft + 0.6 * float(i))) * (0.17 - 0.04 * float(i - 1)) * 0.846;
  }
  mirror = mix(mirror, room(e, 5.5), 0.28);
  mirror = mix(mirror, vec3(dot(mirror, vec3(0.3, 0.55, 0.15))), painted * 0.55);
  mirror *= 1.0 - 0.48 * uDim;

  float sweep = dot(p, along) - uLight.z + wide * 0.09;
  float sheen = exp(-pow(sweep / 0.085, 2.0)) + 0.45 * exp(-pow(sweep / 0.25, 2.0));
  sheen *= (0.75 + 1.1 * max(scratch, -0.3)) * (1.0 - 0.45 * uDim);

  vec3 color = metal * (mirror * 0.55 + 0.1 + painted * 0.2) * (1.0 + scratch * 0.34 + wide * 0.18);
  color += metal * mix(vec3(1.0), tint / max(max(tint.r, tint.g), max(tint.b, 0.01)), 0.6) * sheen * (0.34 + 0.34 * painted);
  color += vec3(0.05) * sheen * max(scratch, 0.0);
  float glint = step(0.94, noise(vec2(g.x * 0.02 + 3.0, g.y * 0.8))) * (1.0 - ground);
  color += glint * 0.05 * mirror;
  color += ground * metal * pow(abs(dot(along, normalize(vec2(0.55, -0.83)))), 6.0) * 0.22;

  float scale_ = smoothstep(146.0, 160.0, thickness);
  if (scale_ > 0.0) {
    vec2 m = local * (640.0 / unit);
    float flakes = fbm(m * 0.075);
    float edge = smoothstep(0.035, 0.0, abs(fbm(m * 0.11 + 9.0) - 0.48));
    vec3 crust = color * (0.6 + 0.9 * flakes) + vec3(0.02, 0.03, 0.02) * edge;
    crust += vec3(0.14, 0.15, 0.13) * step(0.82, noise(m * 0.55)) * flakes;
    color = mix(color, crust * (1.0 - edge * 0.35), scale_);
  }

  float slope = length(gradient);
  if (groove > 0.002 || slope > 0.002) {
    float lit = dot(gradient / max(slope, 0.02), -LIGHT.xy);
    float rim = smoothstep(0.02, 0.22, slope);
    vec3 floor_ = uBare * room(vec2(e.x, -0.2), 5.0) * 0.28;
    color = mix(color, floor_, smoothstep(0.3, 0.7, groove));
    color += rim * max(lit, 0.0) * 0.34 * uBare;
    color *= 1.0 - rim * max(-lit, 0.0) * 0.6;
  }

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
    vec3 gold = toLinear(vec3(0.72, 0.57, 0.29));
    vec2 b = local * (600.0 / unit);
    float brushed = noise(vec2(b.x * 0.03, b.y * 1.1)) - 0.5;
    vec3 block = gold * (0.3 + 0.55 * room(e * 0.7, 3.0) + 0.5 * sheen) * (1.0 + brushed * 0.35);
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
    vec3 mud = toLinear(vec3(0.62, 0.45, 0.34)) * (0.55 + 0.75 * lumps) * (0.9 + 0.2 * noise(m * 0.8));
    mud *= 1.0 + clamp((around - beyond) * 0.28, -0.55, 0.45);
    if (cover.a > 0.1) {
      vec2 q = m * 0.085 + fbm(m * 0.05) * 1.3;
      vec2 base = floor(q);
      float first = 9.0;
      float second = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 c = base + vec2(x, y);
        float dist = length(c + vec2(hash(c), hash(c + 9.7)) - q);
        if (dist < first) { second = first; first = dist; } else second = min(second, dist);
      }
      mud = mix(mud * 1.2, mud * 0.25, (1.0 - smoothstep(0.0, 0.09, second - first)) * min(cover.a * 3.0, 1.0));
    }
    float ragged = smoothstep(0.38, 0.62, clay + (fbm(m * 0.3) - 0.5) * 0.5);
    color = mix(color, mud, ragged);
  }

  float celsius = 22.0 + texture(uRise, uv).r + front * 380.0;
  float glow = smoothstep(372.0, 440.0, celsius);
  color = mix(color, vec3(0.6, 0.08, 0.008) * (0.8 + 0.4 * noise(local * 0.08 + uTime * 0.9)), glow * 0.55);
  color += vec3(1.1, 0.34, 0.05) * front * 0.45;
  if (uThermal > 0.0) {
    float heat = clamp((celsius - 30.0) / 320.0, 0.0, 1.0);
    vec3 warm = mix(vec3(0.5, 0.02, 0.0), vec3(1.0, 0.52, 0.08), smoothstep(0.3, 0.9, heat));
    color = mix(color * (1.0 - 0.25 * uThermal), warm, smoothstep(0.02, 0.75, heat) * 0.78 * uThermal);
  }

  if (flame > 0.0) {
    float d2 = dot(fromFlame, fromFlame) / (unit * unit);
    float flicker = 0.85 + 0.15 * noise(vec2(uTime * 14.0, 1.0));
    color += (metal * 0.6 + 0.012) * flame * flicker * (vec3(1.5, 0.55, 0.12) * exp(-d2 / 0.03) + vec3(0.08, 0.28, 1.1) * exp(-d2 / 0.005));
    vec2 streak = vec2(dot(fromFlame, along), dot(fromFlame, across)) / unit;
    color += vec3(0.25, 0.5, 1.0) * flame * flicker * exp(-pow(streak.x / 0.016, 2.0) - pow(streak.y / 0.16, 2.0)) * (0.3 + max(scratch, 0.0));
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
      water = mix(water, room(e - n.xy * 0.8, 1.0) * 0.6, 0.35 * r * r);
      water += vec3(1.6) * smoothstep(0.93, 0.985, dot(n, normalize(vec3(-0.45, -0.55, 0.7))));
      color = mix(color, water, inside);
    }
  }

  color = color / (1.0 + max(color - 0.8, 0.0) * 0.8);
  float chamfer = smoothstep(-max(radius * 0.6, 3.0), 0.0, outline);
  float facing = dot(normalize(local - halfSize), LIGHT.xy);
  vec3 edgeLight = mix(uBare * 0.14, vec3(1.0, 0.98, 0.95), smoothstep(-0.1, 0.95, facing)) + uBare * 0.2 * max(-facing, 0.0);
  color = mix(color, edgeLight * (1.0 - 0.3 * uDim), chamfer * 0.9);
  outColor = vec4(toSrgb(color) + (hash(vScreen) - 0.5) / 255.0, 1.0) * alpha;
}`
