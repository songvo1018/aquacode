import { ATLAS_COLUMNS, G } from "./atlas";
import { BONE, CORAL_RAMPS, LAMP_RAMPS } from "./palette";

const table = (name: string, rows: readonly (readonly number[])[]) =>
  `const int ${name}[${rows.length * 5}] = int[${rows.length * 5}](${rows.flat().join(", ")});`;

export const MAX_LAMPS = 8;

/** Пузырей на экране: три столба по пять, в последнем четыре */
export const BUBBLES = 14;

/** Во всех буферах строка 0 – верх экрана. Переворот только при выводе. */

export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/** Шум. Одинаков во всех шагах */
const NOISE = `
uniform float uTime;
uniform float uDay;

uint ihash(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  return v.x ^ (v.y >> 16u);
}
float hash(vec2 p) { return float(ihash(uvec2(ivec2(floor(p)) + 32768)) & 0xffffu) / 65535.0; }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float caustic(vec2 p) {
  float a = noise(p * vec2(13.0, 9.0) + vec2(uTime * 0.16, uTime * 0.05));
  float b = noise(p * vec2(17.0, 11.0) - vec2(uTime * 0.12, uTime * 0.07) + 31.0);
  float r = 1.0 - abs(a - b) * 3.2;
  return r > 0.0 ? r * r * r : 0.0;
}
`;

/** Лампы. Координаты в долях высоты экрана */
const LAMPS = `
uniform int uLampCount;
uniform vec4 uLamps[${MAX_LAMPS}];    // x, y, направление (0 – вниз), размер
uniform vec4 uLampLook[${MAX_LAMPS}]; // яркость, тип: 0 рассеянная, 1 прожектор, 2 точечная; шкала цвета
`;

/** Яркость света хранится в 8 битах, поэтому делится на этот предел */
const LIGHT_RANGE = "2.0";

/**
 * Шаг 0. Свет всех ламп, один раз на кадр: столбец на ячейку, две строки на ячейку.
 * R – яркость, G – шкала цвета самой яркой лампы (+8, если она рассеянная), BA – направление к свету
 */
export const LIGHT_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uSize;
out vec4 outLight;
${NOISE}
${LAMPS}
float spot(vec2 p, vec4 l) {
  float size = l.w;
  vec2 v = p - l.xy, d = vec2(sin(l.z), cos(l.z));
  float along = dot(v, d);
  float across = v.x * d.y - v.y * d.x;
  float width = 0.022 * size + max(along, 0.0) * (0.2 + 0.14 * size);
  float k = across / width;
  float halo = exp(-dot(v, v) / (0.0016 * size * size)) * 0.55;
  float shape = smoothstep(1.0, 0.35, abs(k)) * smoothstep(-0.004, 0.01, along);
  if (shape <= 0.0) return halo;
  float reach = max(along, 0.0) / (0.62 * (0.55 + 0.45 * size));
  float fall = 1.0 / (1.0 + reach * reach * 1.6);
  float streak = 0.86 + 0.28 * noise(vec2(k * 4.0 + 20.0, uTime * 0.12));
  return shape * fall * streak + halo;
}
float point(vec2 p, vec4 l) {
  vec2 v = p - l.xy;
  float d2 = dot(v, v) / (l.w * l.w);
  return smoothstep(0.34, 0.04, sqrt(d2)) * 0.95 / (1.0 + d2 / 0.007) + 0.4 * exp(-d2 / 0.0006);
}
float ambient(vec2 p, vec4 l) {
  float across = (p.x - l.x) / (0.5 * l.w), down = p.y - l.y;
  return 0.42 * exp(-across * across) * exp(-max(down, 0.0) * 1.5) * smoothstep(-0.25, 0.05, down);
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize.y;
  float total = 0.0, best = 0.0, ramp = 0.0;
  vec2 to = vec2(0.0);
  for (int i = 0; i < uLampCount; i++) {
    vec4 l = uLamps[i], look = uLampLook[i];
    float v = look.x * (look.y < 0.5 ? ambient(p, l) : (look.y < 1.5 ? spot(p, l) : point(p, l)));
    total += v;
    if (v > best) { best = v; ramp = look.z + (look.y < 0.5 ? 8.0 : 0.0); }
    vec2 d = look.y < 0.5 ? vec2(0.0, -1.0) : l.xy - p;
    to += v * d / max(length(d), 1e-4);
  }
  float n = length(to);
  outLight = vec4(total / ${LIGHT_RANGE}, ramp / 255.0, (n > 1e-5 ? to / n : vec2(0.0)) * 0.5 + 0.5);
}`;

/**
 * Шаг 1а. Вода, рельеф, частицы. R – яркость, G – доля света ламп,
 * B – материал + 4 × слой рельефа, A – мелкая деталь
 */
export const BACKDROP_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uScene;
uniform sampler2D uRelief;
uniform sampler2D uLight;
uniform float uDecline;
uniform float uParallax; // смещение в долях высоты
uniform float uCoralX;
uniform vec3 uBubbles[${BUBBLES}]; // x, y, радиус
uniform vec3 uColumns;
out vec4 outColor;
${NOISE}
${LAMPS}
float aspect;

float reliefAt(float x, int layer) {
  float n = float(textureSize(uRelief, 0).x - 1);
  float f = clamp(x / aspect, 0.0, 1.0) * n;
  int i = int(min(floor(f), n - 1.0));
  return mix(texelFetch(uRelief, ivec2(i, 0), 0)[layer], texelFetch(uRelief, ivec2(i + 1, 0), 0)[layer], f - float(i));
}

float water(vec2 p) {
  float top = mix(0.24, 0.66, uDay), bottom = mix(0.06, 0.24, uDay);
  float l = mix(top, bottom, pow(clamp(p.y, 0.0, 1.0), 0.8));
  l += (noise(p * vec2(1.7, 3.4) + vec2(uTime * 0.018, 0.0)) - 0.5) * 0.10;
  l += (noise(p * vec2(4.0, 9.0) - vec2(uTime * 0.026, 7.0)) - 0.5) * 0.05;
  // Лучи от поверхности
  float s = p.x + p.y * 0.42;
  float r = noise(vec2(s * 5.0 + 3.0, uTime * 0.045)) * 0.6 + noise(vec2(s * 13.0, uTime * 0.07 + 9.0)) * 0.4;
  l += smoothstep(0.42, 0.85, r) * exp(-p.y * 1.5) * smoothstep(0.0, 0.18, p.y) * uDay * 0.26;
  l *= 1.0 - 0.38 * uDecline;
  return l;
}

void main() {
  float px = 1.0 / uScene.y;
  aspect = uScene.x * px;
  vec2 p = gl_FragCoord.xy * px;
  float lamp = texture(uLight, gl_FragCoord.xy / uScene).r * ${LIGHT_RANGE};
  float warm = lamp;
  float level;
  float material = 0.0;
  float detail = 0.0;
  float layer = 0.0; // 0 – вода, 1 – дальняя гряда, 2 – средняя, 3 – дно, 5 – передний план

  // От ближнего к дальнему: закрытое не вычисляется
  float ground = reliefAt(p.x, 2);
  float front = reliefAt(p.x - uParallax, 3);

  if (p.y > front) {
    level = mix(0.03, 0.10, uDay) + (noise((p - vec2(uParallax, 0.0)) * vec2(40.0, 30.0)) - 0.5) * 0.06
          + smoothstep(0.012, 0.0, p.y - front) * 0.05;
    warm = 0.0;
    layer = 5.0;
  } else if (p.y > ground) {
    float below = p.y - ground;
    vec2 floorPos = vec2(p.x, below * 3.5);
    float grain = noise(p * vec2(60.0, 90.0)) * 0.5 + noise(vec2(p.x * 9.0, below * 46.0)) * 0.5;
    float lit = mix(0.16, 0.60, uDay) * (1.0 - 0.35 * uDecline);
    level = lit * exp(-below * 5.0) + (grain - 0.5) * 0.20;
    level += caustic(floorPos) * (uDay * 0.42 + lamp * 0.3) * exp(-below * 7.0);
    level += lamp * 0.75 * exp(-below * 4.0);
    // Тень у основания коралла
    vec2 shadow = vec2((p.x - uCoralX) / 0.05, (below - 0.012) / 0.02);
    level *= 1.0 - 0.45 * exp(-dot(shadow, shadow));
    material = 1.0;
    layer = 3.0;
  } else {
    float far = reliefAt(p.x + uParallax, 0);
    float mid = reliefAt(p.x + uParallax * 0.5, 1);
    float open = water(p);
    if (p.y > mid) {
      float tex = noise(vec2(p.x + uParallax * 0.5, p.y) * vec2(34.0, 22.0));
      level = open * 0.50 - 0.02 + (tex - 0.5) * 0.06 + smoothstep(0.022, 0.0, p.y - mid) * 0.07 * (0.3 + uDay) + lamp * 0.20;
      warm *= p.y > far ? 0.35 : 0.5;
      layer = 2.0;
    } else {
      level = open + lamp * 0.2;
      if (p.y > far) {
        float tex = noise(vec2(p.x + uParallax, p.y) * vec2(26.0, 18.0));
        level = level * 0.70 - 0.012 + (tex - 0.5) * 0.035 + smoothstep(0.03, 0.0, p.y - far) * 0.05 * uDay;
        warm *= 0.7;
        layer = 1.0;
      }
    }

    // Взвесь: одна точка брайля на частицу, ярче в свете
    float drift = sin(uTime * 0.1 + p.y * 3.0) * 0.2;
    for (int i = 0; i < 2; i++) {
      float scale = i == 0 ? 15.0 : 9.0;
      vec2 q = p * scale + vec2(uTime * (0.05 + 0.03 * float(i)) + drift, -uTime * 0.03 + float(i) * 40.0);
      vec2 c = floor(q);
      if (hash(c + 13.0) >= 0.42) continue;
      vec2 at = c + 0.2 + 0.6 * vec2(hash(c), hash(c + 71.0));
      vec2 d = abs(q - at) / scale;
      if (max(d.x, d.y) < px * 0.5) detail = max(detail, clamp(0.12 + level * 0.45 + lamp * 0.9, 0.0, 1.0));
    }

    // Пузыри: положения готовит процессор, здесь только столб, рядом с которым точка
    for (int s = 0; s < 3; s++) {
      if (abs(p.x - uColumns[s]) > 0.03 + px * 5.0) continue;
      for (int i = s * 5; i < min(s * 5 + 5, ${BUBBLES}); i++) {
        vec3 b = uBubbles[i];
        vec2 v = p - b.xy;
        float d2 = dot(v, v), outer = b.z + px * 0.35, inner = b.z - px * 0.75;
        if (d2 < outer * outer && d2 > inner * inner) detail = max(detail, clamp(0.35 + level * 0.6 + lamp * 0.5, 0.0, 1.0));
      }
    }
  }

  for (int i = 0; i < uLampCount; i++) {
    vec4 l = uLamps[i], look = uLampLook[i];
    if (look.y < 0.5) continue;
    vec2 v = p - l.xy;
    float s = l.w, glow = min(look.x, 1.0);
    if (look.y > 1.5) {
      // Точечная: шарик на короткой ножке
      float d2 = dot(v, v), r = 0.013 * s;
      if (abs(v.x) < px * 0.5 && v.y > 0.0 && v.y < 0.05 && p.y < ground + 0.01) { material = 3.0; detail = 0.0; }
      if (d2 < r * r) { material = 2.0; level = 0.25 + 0.75 * glow; detail = 0.0; }
      continue;
    }
    // Прожектор: корпус и трос (если смотрит вниз) либо ножка
    vec2 d = vec2(sin(l.z), cos(l.z));
    float along = dot(v, d), across = abs(v.x * d.y - v.y * d.x);
    if (abs(v.x) < px * 0.5 && (d.y > -0.2 ? v.y < 0.0 : (v.y > 0.0 && p.y < ground))) { material = 3.0; detail = 0.0; }
    if (along < 0.004 && along > -0.034 * s && across < mix(0.022, 0.011, clamp(-along / (0.034 * s), 0.0, 1.0)) * s) {
      material = 2.0;
      level = along > -0.009 * s ? 0.25 + 0.75 * glow : 0.22 + 0.2 * uDay;
      detail = 0.0;
    }
  }

  outColor = vec4(clamp(level, 0.0, 1.0), clamp(warm, 0.0, 1.0), (material + layer * 4.0) / 255.0, detail);
}`;

/** Шаг 1б. Кораллы: капсулы, покачивание считается здесь. */
export const CORAL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aLine;
layout(location = 1) in vec4 aShape; // r0, r1, z, вид
layout(location = 2) in vec3 aLife;  // угасание, податливость концов
layout(location = 3) in vec4 aBase;  // основание, шкала цвета, слой (+4 у фоновых)
layout(location = 4) in float aDecor; // декор (объекты и ежи) не приглушается и рисуется поверх
uniform bool uGhost;
uniform vec2 uScene;
uniform float uTime;
uniform float uCurrent;
uniform float uParallax;
out vec2 vPos;
flat out vec4 vLine;
flat out vec4 vShape;
flat out vec4 vLook; // угасание, высота, шкала + 16 × слой, низ
flat out float vGhost;
flat out float vDecor;

vec2 place(vec2 local, float sway) {
  float push = sin(uTime * 0.55 + local.y * 5.0 + aBase.x * 3.0) + 0.45 * sin(uTime * 0.91 + local.x * 9.0);
  float layer = mod(aBase.w, 4.0);
  float drift = layer < 0.5 ? uParallax : (layer < 1.5 ? uParallax * 0.5 : 0.0);
  return aBase.xy + local + vec2(push * 0.0065 * uCurrent * sway * sway - drift, 0.0);
}
void main() {
  vec2 a = place(aLine.xy, aLife.y), b = place(aLine.zw, aLife.z);
  // Тонкая ветка – ровно одна точка буфера: не рвётся и не двоится на соседние ячейки
  vec2 rr = aShape.xy * uScene.y;
  vShape = vec4(mix(rr, vec2(0.56), lessThan(rr, vec2(1.5))) / uScene.y, aShape.zw);
  float r = max(vShape.x, vShape.y) + 1.0 / uScene.y;
  vec2 d = b - a;
  float len = length(d);
  d = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vPos = mix(a - d * r, b + d * r, corner.x) + vec2(-d.y, d.x) * r * (corner.y * 2.0 - 1.0);
  vLine = vec4(a, b);
  vGhost = uGhost && aBase.w < 3.5 && aDecor < 0.5 ? 1.0 : 0.0;
  vDecor = aDecor;
  vLook = vec4(aLife.x, clamp(-(aLine.y + aLine.w) * 0.5 / 0.42, 0.0, 1.0), aBase.z + 16.0 * aBase.w, aBase.y);
  gl_Position = vec4(vPos.x * uScene.y / uScene.x * 2.0 - 1.0, vPos.y * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Только форма, свет добавит шаг 2: так перекрытые ветки почти ничего не стоят.
 * 0: нормаль, тон, присутствие и угасание. 1: направление, вид + толщина, высота, шкала + слой
 */
export const CORAL_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPos;
flat in vec4 vLine;
flat in vec4 vShape;
flat in vec4 vLook;
flat in float vGhost;
flat in float vDecor;
uniform vec2 uScene;
layout(location = 0) out vec4 outShape;
layout(location = 1) out vec4 outLook;
void main() {
  // Правка фона: от переднего плана остаётся каждая третья ячейка, сквозь остальные виден фон
  if (vGhost > 0.5) {
    ivec2 cell = ivec2(gl_FragCoord.xy) / ivec2(2, 4);
    if ((cell.x + cell.y * 2) % 3 != 0) discard;
  }
  vec2 a = vLine.xy, ab = vLine.zw - a, ap = vPos - a;
  float len2 = dot(ab, ab);
  float t = len2 > 1e-10 ? clamp(dot(ap, ab) / len2, 0.0, 1.0) : 0.0;
  float r = mix(vShape.x, vShape.y, t);
  vec2 off = ap - ab * t;
  float kind = floor(vShape.w + 0.5);
  if (dot(off, off) > r * r || (kind == 7.0 && vPos.y > vLook.w)) discard;
  vec2 d = len2 > 1e-10 ? ab : vec2(0.0, 1.0);
  float angle = atan(-d.y, d.x) / 3.14159265;
  if (angle < 0.0) angle += 1.0;
  float thick = r * uScene.y > 1.9 ? 8.0 : 0.0;
  outShape = vec4(off / r * 0.5 + 0.5, mix(0.55, 1.12, clamp(vShape.z, 0.0, 1.0)) / 1.5, 0.2 + 0.8 * vLook.x);
  outLook = vec4(min(angle, 0.996), (kind + thick + (vDecor > 0.5 ? 16.0 : 0.0)) / 255.0, vLook.y, vLook.z / 255.0);
}`;

/** Шаг 1в. Рыбы: тело и хвост рисуются в отдельный слой, свет берётся из общей карты. */
export const FISH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aFish; // центр, полуширина, полувысота
layout(location = 1) in vec4 aLook; // направление, шкала, фаза, плоскость
layout(location = 2) in float aSpecies;
uniform vec2 uScene;
out vec2 vLocal;
flat out vec4 vLook;
flat out float vSpecies;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 p = aFish.xy + corner * aFish.zw;
  vLocal = corner;
  vLook = aLook;
  vSpecies = aSpecies;
  gl_Position = vec4(p.x * uScene.y / uScene.x * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FISH_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vLocal;
flat in vec4 vLook;
flat in float vSpecies;
uniform sampler2D uLight;
uniform float uTime;
uniform float uDay;
out vec4 outFish;

void main() {
  // Зеркалим рыбу по направлению движения: голова всегда в +x
  vec2 p = vLocal;
  p.x *= vLook.x;

  float depth = vLook.w;
  bool near = depth > 1.5;
  bool mid = depth > 0.5 && !near;
  // В средней плоскости заполняем только половину точек: получается полупрозрачная рыба
  ivec2 sub = ivec2(gl_FragCoord.xy) % ivec2(2, 4);
  bool midFill = ((sub.x + sub.y * 2) & 1) == 0;

  // Три вида: вытянутая мелкая рыба, высокая рыба-ангел и округлый хирург.
  bool angelfish = vSpecies > 0.5 && vSpecies < 1.5;
  bool tang = vSpecies > 1.5;
  vec2 center = angelfish ? vec2(0.08, 0.0) : tang ? vec2(0.10, 0.0) : vec2(0.18, 0.0);
  vec2 radii = angelfish ? vec2(0.40, 0.70) : tang ? vec2(0.56, 0.52) : vec2(0.62, 0.42);
  float tipX = angelfish ? -0.98 : tang ? -0.88 : -0.98;
  float baseX = angelfish ? -0.26 : tang ? -0.44 : -0.32;
  float tailH = angelfish ? 0.44 : tang ? 0.32 : 0.45;

  // Тело — эллипс, хвост — треугольник, кончик хвоста покачивается.
  // Дальние рыбы остаются контуром, ближние становятся плотными и непрозрачными.
  vec2 body = (p - center) / radii;
  float bodyRadius = dot(body, body);
  bool bodyEdge = bodyRadius < 1.0 && bodyRadius > 0.35;
  bool bodyFill = bodyRadius < 0.35 && (near || (mid && midFill));
  bool inBody = bodyEdge || bodyFill;
  float t = clamp((p.x - tipX) / (baseX - tipX), 0.0, 1.0);
  float wiggle = sin(uTime * 6.0 + vLook.z) * 0.28;
  float wave = mix(wiggle, 0.0, t);
  float edge = tailH * t;
  bool tailEdge = p.x > tipX && p.x < baseX &&
                  (abs(p.y - wave - edge) < 0.10 || abs(p.y - wave + edge) < 0.10);
  bool tailFill = p.x > tipX && p.x < baseX && abs(p.y - wave) < edge &&
                  (near || (mid && midFill));
  bool inTail = tailEdge || tailFill;
  // Глаз — отдельная точка впереди, чтобы рыба читалась даже в одну ячейку
  vec2 eyeCenter = center + vec2(radii.x * 0.55, -radii.y * 0.28);
  float eyeR = angelfish ? 0.085 : 0.09;
  vec2 eye = (p - eyeCenter) / vec2(eyeR, eyeR);
  bool inEye = dot(eye, eye) < 1.0;
  if (!inBody && !inTail && !inEye) discard;

  // Тот же свет, что и у остальных слоёв: день, лампы и их направление
  ivec2 cell = ivec2(gl_FragCoord.xy) / ivec2(2, 4);
  vec4 light = texelFetch(uLight, ivec2(cell.x, cell.y * 2 + 1), 0);
  float lamp = light.r * ${LIGHT_RANGE};
  vec2 toLamp = light.ba * 2.0 - 1.0;
  float top = 0.5 - p.y * 0.5;
  float facing = 0.72 + 0.28 * dot(vec2(0.0, -1.0), toLamp);
  float shade = mix(0.18, 0.55, uDay) * (0.82 + 0.18 * top)
              + lamp * 0.95 * facing * (0.65 + 0.35 * top);
  shade *= mix(1.0, 0.72, depth / 2.0);
  if (inEye) shade *= 0.45;

  // R – яркость, G – шкала цвета / 15, B – плоскость / 2, A – признак рыбы
  outFish = vec4(clamp(shade, 0.0, 1.0), vLook.y / 15.0, depth / 2.0, 1.0);
}`;

/**
 * Шаг 2. Ячейка: R – глиф (младший байт), G – цвет символа + старший бит глифа, B – фон,
 * A – ступень яркости и признак коралла для гистерезиса.
 */
export const CELLS_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform sampler2D uBackdrop;
uniform sampler2D uCoral;
uniform sampler2D uCoralLook;
uniform sampler2D uFish;
uniform sampler2D uLight;
uniform usampler2D uPrevious;
uniform bool uHasPrevious;
uniform bool uHasFish;
uniform float uDusk;
uniform vec2 uGrid;
out uvec4 outCell;
${NOISE}
${table("LAMP", LAMP_RAMPS.map((r) => r.colors))}
${table("CORAL", CORAL_RAMPS.map((r) => r.colors))}
${table("BONE", [BONE])}
/** Дальние слои: насколько цвет уходит в воду */
const float FOG[8] = float[8](0.7, 0.48, 0.0, 0.0, 0.72, 0.62, 0.62, 0.62);

float chance(ivec2 v) {
  uvec2 u = uvec2(v) * uvec2(1597334677u, 3812015801u);
  uint h = (u.x ^ u.y) * 1597334677u;
  return float(h >> 16u) / 65535.0;
}

/** Ступень меняется, только если значение вышло за её границу с запасом */
int quantize(float v, int prev, bool usePrev) {
  if (usePrev && abs(v - float(prev)) < 0.5 + 0.28) return prev;
  return int(floor(v + 0.5));
}

void emit(int glyph, int fg, int bg, int state) {
  outCell = uvec4(glyph & 255, fg | ((glyph >> 8) << 5), bg, state);
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 origin = cell * ivec2(2, 4);
  float level = 0.0, warm = 0.0, detail = 0.0;
  int detailMask = 0, sand = 0, lampBody = 0, cable = 0;
  float lampLevel = 0.0;
  int coral = 0, polypMask = 0, debris = 0, groove = 0, dome = 0, ramp5 = 0, polypRamp = 0, depth = 2;
  int fishMask = 0, fishRamp = 0, fishDepth = 2, fishSamples = 0;
  float fishShade = 0.0;
  bool thick = false, tip = false, bulb = false, ribbon = false, hasDecor = false;
  float shade = 0.0, bleach = 0.0, polypShade = 0.0, best = -1.0, dir = 0.0;
  vec2 centre = vec2(0.0);

  vec4 light = texelFetch(uLight, ivec2(cell.x, cell.y * 2 + 1), 0);
  float lamp = light.r * ${LIGHT_RANGE};
  int lampRamp = int(light.g * 255.0 + 0.5);
  bool soft = lampRamp >= 8;
  lampRamp = (lampRamp & 7) * 5;
  vec2 toLamp = light.ba * 2.0 - 1.0;
  float shine = -1.0; // каустика на кораллах, считается при первой надобности

  for (int i = 0; i < 8; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec4 b = texelFetch(uBackdrop, origin + o, 0);
    int m = int(b.b * 255.0 + 0.5);
    int terrain = (m >> 2) - 1;
    m &= 3;
    level += b.r; warm += b.g;
    if (m == 1) sand++;
    if (m == 2) { lampBody++; lampLevel = max(lampLevel, b.r); }
    if (m == 3) cable++;
    if (b.a > 0.02) { detailMask |= 1 << i; detail = max(detail, b.a); }

    if (uHasFish) {
      vec4 f = texelFetch(uFish, origin + o, 0);
      if (f.a > 0.5) {
        fishMask |= 1 << i;
        fishShade += f.r;
        if (fishSamples == 0) {
          fishRamp = int(f.g * 15.0 + 0.5);
          fishDepth = int(f.b * 2.0 + 0.5);
        }
        fishSamples++;
      }
    }

    vec4 c = texelFetch(uCoral, origin + o, 0);
    if (c.a < 0.1) continue;
    vec4 e = texelFetch(uCoralLook, origin + o, 0);
    int look = int(e.a * 255.0 + 0.5);
    int kind = int(e.g * 255.0 + 0.5);
    bool decor = (kind & 16) != 0;
    bool wide = (kind & 8) != 0;
    kind &= 7;
    // Ближняя гряда закрывает кораллы, стоящие за ней, но не декор
    if (!decor && terrain > ((look >> 4) & 3)) continue;
    float dead = (c.a - 0.2) / 0.8;
    vec2 n = c.xy * 2.0 - 1.0;
    float bulge = sqrt(max(0.0, 1.0 - dot(n, n)));
    float v = mix(0.16, 0.56, uDay) * mix(0.8, 1.1, e.b) * (0.62 + 0.38 * bulge - 0.24 * n.y)
            + lamp * 0.72 * (0.55 + 0.45 * dot(n, toLamp) + 0.2 * bulge);
    v *= c.b * 1.5;
    if (uDay > 0.01) {
      if (shine < 0.0) shine = caustic((vec2(cell) + 0.5) * vec2(2.0, 4.0) / (uGrid.y * 4.0)) * 0.10 * uDay;
      v += shine;
    }
    if (kind == 1 || kind == 6) v += 0.16;
    if (kind == 3) v *= 0.8;
    if (kind == 4) v *= 0.45;
    v *= 1.0 - 0.2 * dead;
    if (kind == 2) { polypMask |= 1 << i; polypShade = max(polypShade, v); polypRamp = look & 15; depth = look >> 4; continue; }
    coral++;
    shade += min(v, 1.0);
    bleach += dead;
    centre += vec2(o);
    thick = thick || wide;
    tip = tip || kind == 1;
    bulb = bulb || kind == 6;
    ribbon = ribbon || kind == 5;
    if (kind == 3) debris++;
    if (kind == 4) groove++;
    if (kind == 7) dome++;
    if (decor) hasDecor = true;
    // Извилина важнее поверхности, на которой лежит: её направление и рисуем
    float weight = kind == 4 ? 2.0 + v : v;
    if (decor) weight += 16.0;
    if (weight > best) { best = weight; dir = e.r; ramp5 = look & 15; depth = look >> 4; }
  }
  level /= 8.0; warm /= 8.0;
  // Рассеянный свет без границы: вода только светлеет, цвет лампы виден на взвеси
  if (soft && sand < 4) level += warm * 0.3;

  uvec4 prev = uHasPrevious ? texelFetch(uPrevious, cell, 0) : uvec4(0u);
  int prevState = int(prev.a);
  bool prevCoral = prevState >= 128;
  int prevStep = prevState & 127;

  bool isCoral = hasDecor || coral >= 2 || (coral == 1 && uHasPrevious && prevCoral);
  float fog = FOG[clamp(depth, 0, 7)];
  bool misty = chance(cell + 17) < fog;
  // Дальние кораллы реже; декор не теряется
  if (!hasDecor && chance(cell + 5) < fog * 0.4 && !(thick && coral >= 5)) { isCoral = false; polypMask = 0; }

  // Фон: вода или грунт. Между соседними цветами – заливка ░▒▓
  bool isSand = sand >= 4;
  int ramp = isSand ? 9 : 0;
  int top = isSand ? 4 : 8;
  int step4 = quantize(level * float(top) * 4.0, prevStep, uHasPrevious && !prevCoral && !isCoral);
  step4 = clamp(step4, 0, top * 4 - 1);
  int k = step4 / 4;
  int bg = ramp + k;
  int fg = ramp + k + 1;
  int glyph = step4 % 4;
  float high = 1.0 - smoothstep(0.3, 0.55, float(cell.y) / uGrid.y);
  if (!soft && warm > 0.03 + 0.17 * uDusk * high) {
    // Луч – собственная шкала: вода -> первый цвет лампы -> ... -> последний
    bool same = uHasPrevious && !prevCoral && !isCoral && prevStep >= 64 && prevStep < 96;
    int w = clamp(quantize(pow(warm, 0.8) * (isSand ? 13.0 : 15.0), prevStep - 64, same), 0, 18);
    int wk = w / 4;
    if (wk == 0) { if (w > 0) { glyph = w; fg = LAMP[lampRamp]; if (isSand && lampRamp == 0) fg = 11; } }
    else {
      glyph = w % 4;
      bg = isSand && wk == 1 && lampRamp == 0 ? 11 : LAMP[lampRamp + wk - 1];
      fg = isSand && wk == 1 && lampRamp == 0 ? 12 : LAMP[lampRamp + wk];
    }
    step4 = 64 + w;
  } else if (!isSand) {
    // Закат: вода -> 26 -> 27, плавно к поверхности
    float h = uDusk * (1.0 - float(cell.y) / uGrid.y * 2.0) + (level - 0.28) * 0.9 * uDusk;
    if (h > 0.0) {
      bool same = uHasPrevious && !prevCoral && !isCoral && prevStep >= 96;
      int w = clamp(quantize(h * 5.2, prevStep - 96, same), 0, 7);
      glyph = w % 4;
      if (w >= 4) { bg = 26; fg = 27; } else if (w > 0) fg = 26; else fg = bg;
      if (w > 0 || step4 % 4 == 0) step4 = 96 + w;
      else { glyph = step4 % 4; fg = ramp + k + 1; }
    }
  }
  // Под символом фон однотонный: берём тот из двух цветов, которого в заливке больше
  int flat_bg = glyph >= 2 ? fg : bg;

  // Рыбы рисуются поверх воды и кораллов: маска из восьми точек превращается в брайль
  if (fishMask != 0) {
    float fshade = fishShade / max(float(fishSamples), 1.0);
    int fs = clamp(quantize(fshade * 16.0, prevStep, uHasPrevious), 0, 15);
    int fck = fs / 4;
    if (fishDepth == 0) fck = max(fck - 1, 0);
    int own = fishRamp * 5;
    int cf = CORAL[own + clamp(fck + 1, 1, 4)];
    // Ближняя рыба непрозрачна: полностью закрытая ячейка становится сплошной.
    // Средняя и дальняя — брайль, сквозь который видна вода.
    int fishGlyph = fishDepth >= 2 && fishMask == 255 ? ${G.full} : ${G.braille} + fishMask;
    emit(fishGlyph, cf, flat_bg, step4);
    return;
  }

  if (isCoral) {
    float n = float(coral);
    shade = shade / n * (1.0 - 0.45 * fog); bleach /= n; centre /= n;
    bool solid = thick && coral >= 5;
    int s = clamp(quantize(shade * 16.0, prevStep, uHasPrevious && prevCoral), 0, 15);
    int ck = s / 4;
    bool bone = bleach > 0.04 + 0.9 * chance(cell + 7);
    int own = ramp5 * 5;
    int c0 = bone ? BONE[ck] : CORAL[own + ck];
    int c1 = bone ? BONE[ck + 1] : CORAL[own + ck + 1];
    int c2 = bone ? BONE[min(ck + 2, 4)] : CORAL[own + min(ck + 2, 4)];
    if (misty) { c0 = min(k + 1, 7); c1 = min(k + 2, 8); c2 = c1; }
    // Ночью часть живых кончиков слабо светится
    bool glow = !bone && !misty && uDay < 0.35 && (tip || bulb) && shade < 0.42 && chance(cell / 2 + 91) < 0.6;

    float a = dir * 180.0;
    float lean = min(a, 180.0 - a); // 0 – горизонтально, 90 – вертикально
    int g;
    if (lean > 74.0) {
      g = ${G.pipe};
      if (thick) g = centre.x > 0.6 ? ${G.parenL} : (centre.x < 0.4 ? ${G.parenR} : ${G.pipe});
      if (ribbon) g = (cell.y & 1) == 0 ? ${G.parenL} : ${G.parenR};
    } else if (lean > 27.0) g = a < 90.0 ? ${G.slash} : ${G.backslash};
    else g = centre.y < 0.9 ? ${G.overline} : (centre.y > 2.1 ? ${G.underscore} : ${G.dash});

    if (solid) {
      if (groove >= 6) emit(${G.full}, c0, c0, 128 | s);
      else if (groove >= 2) emit(g, bone ? BONE[max(ck - 1, 0)] : CORAL[own + max(ck - 1, 0)], c1, 128 | s);
      else emit(s % 4, c1, c0, 128 | s);
      return;
    }
    if (tip && debris == 0) g = ${G.star};
    if (bulb && debris == 0) g = ${G.o};
    int cf = thick ? c0 : c1;
    if (!thick && s % 4 >= 2 && ck < 3) cf = c2;
    if ((tip || bulb) && !bone && !misty && shade > 0.5) cf = ramp5 == 0 ? (shade > 0.8 ? 20 : 19) : CORAL[own + 4];
    if (glow) cf = 31;
    emit(g, cf, flat_bg, 128 | s);
    return;
  }

  if (lampBody >= 3) {
    int l = clamp(int(lampLevel * 5.0), 0, 4);
    if (lampLevel > 0.45) emit(${G.full}, LAMP[lampRamp + l], LAMP[lampRamp + l], step4);
    else emit(${G.equals}, 29, 28, step4);
    return;
  }
  if (cable > 0) { emit(${G.pipe}, min(flat_bg + 2, 8), flat_bg, step4); return; }

  if (polypMask != 0) {
    int cf = polypRamp == 0 ? (polypShade > 0.62 ? 20 : (polypShade > 0.34 ? 19 : 17)) : CORAL[polypRamp * 5 + (polypShade > 0.5 ? 4 : 3)];
    if (uDay < 0.35 && polypShade < 0.4) cf = 31;
    if (misty) cf = min(k + 2, 8);
    emit(${G.braille} + polypMask, cf, flat_bg, step4);
    return;
  }
  if (detailMask != 0 && !isSand) {
    int cf = warm > (soft ? 0.08 : 0.25) ? LAMP[lampRamp + clamp(int(detail * 5.0), 1, 4)] : clamp(int(detail * 9.0), min(k + 2, 8), 8);
    if (flat_bg == 26) cf = 27;
    if (flat_bg == 27) cf = 19;
    emit(${G.braille} + detailMask, cf, flat_bg, step4);
    return;
  }
  // Кромка дна
  if (sand > 0 && sand < 4) { emit(${G.underscore}, 10 + clamp(int(level * 4.0), 0, 3), flat_bg, step4); return; }
  // Камешки
  if (isSand && sand == 8) {
    float h = chance(cell + 301);
    if (h < 0.05) { emit(h < 0.02 ? ${G.comma} : (h < 0.035 ? ${G.dot} : ${G.colon}), min(fg + 1, fg < 14 ? 13 : 25), flat_bg, step4); return; }
  }
  emit(glyph, fg, bg, step4);
}`;

/** Шаг 3. Прямоугольник на каждую изменившуюся ячейку: за кадр меняется около 1% символов. */
export const OUTPUT_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uCells;
uniform usampler2D uPrevious;
uniform bool uFull;
uniform ivec2 uGrid;
uniform vec2 uCell;
uniform vec2 uCanvas;
flat out ivec4 vCell; // угол глифа в атласе, цвета символа и фона
out vec2 vInside;
void main() {
  ivec2 cell = ivec2(gl_InstanceID % uGrid.x, gl_InstanceID / uGrid.x);
  uvec4 c = texelFetch(uCells, cell, 0);
  if (!uFull && c.rgb == texelFetch(uPrevious, cell, 0).rgb) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  int glyph = int(c.r | ((c.g >> 5u) << 8u));
  vCell = ivec4(ivec2(glyph & ${ATLAS_COLUMNS - 1}, glyph >> ${Math.log2(ATLAS_COLUMNS)}) * ivec2(uCell), int(c.g & 31u), int(c.b));
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vInside = corner * uCell;
  vec2 at = (vec2(cell) + corner) * uCell / uCanvas;
  gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;

export const OUTPUT_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uAtlas;
uniform sampler2D uPalette;
flat in ivec4 vCell;
in vec2 vInside;
out vec4 outColor;
void main() {
  bool ink = texelFetch(uAtlas, vCell.xy + ivec2(vInside), 0).r > 0.5;
  outColor = texelFetch(uPalette, ivec2(ink ? vCell.z : vCell.w, 0), 0);
}`;
