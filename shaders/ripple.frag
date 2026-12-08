#version 300 es
// ripple.frag — colors the light-show wall.
//
// Rules 0-7 are the interpolation rules from the course examples
// (cube-color-alternatives, examples 5 "custom interpolation" and 6 "per-triangle
// rules"). Like example 6, EVEN triangles use one rule and ODD triangles another,
// picked with the radio buttons on the page. On our wall, triangles alternate
// point-up / point-down, so the two rules form a checkerboard.
//
// Rule 8 (Y2K) ignores the triangles: it covers the whole wall with stars and
// chunky asterisks that pop up at random, overlap, and fade.
//
// On top: optional glowing edges, and the random per-triangle fade that makes the
// wall appear only while you spin.
precision highp float;

in vec3 vBary;          // this pixel's weights: how close it is to each corner (they add up to 1)
flat in vec3 vColor0;   // the triangle's three corner colors, not interpolated
flat in vec3 vColor1;
flat in vec3 vColor2;
flat in float vDelay;   // this triangle's random turn-on point, 0..1
flat in int vTriangle;  // this triangle's number
in vec2 vWall;          // this pixel's spot on the unrolled wall: (laps around 0..1, height m)

uniform int uModeEven;       // rule for even triangles (0, 2, 4, ...), from the radio buttons
uniform int uModeOdd;        // rule for odd triangles (1, 3, 5, ...)
uniform float uTime;         // seconds, for the animated rules
uniform float uRipplePhase;  // how far the ripples have traveled (rule 5; faster when you spin)
uniform float uShowLevel;    // 0 = dark .. 1 = all lit; rises slowly while you spin, drains after
uniform bool uGlowEdges;     // add glowing white edges on top of rules 0-7
uniform float uCircumference; // meters around the wall (rule 8 works in meters)
uniform vec4 uSpawnWindows;   // rule 8: when you were spinning. xy = current spin (start, end), zw = previous

out vec4 fragColor;

const float PI = 3.14159265;

// -----------------------------------------------------------------------------
// interpolate(): one INTERPOLATION RULE = one way to turn the three corner
// colors (c0, c1, c2) and this pixel's weights (b) into a color.
// -----------------------------------------------------------------------------
vec3 interpolate(int mode, vec3 b, vec3 c0, vec3 c1, vec3 c2) {

  // RULE 0 - LINEAR: the weighted average. What the rasterizer normally does.
  if (mode == 0) {
    return b.x * c0 + b.y * c1 + b.z * c2;
  }

  // RULE 1 - NEAREST VERTEX: no mixing; use the corner with the biggest weight.
  // Each triangle splits into 3 flat patches.
  if (mode == 1) {
    if (b.x >= b.y && b.x >= b.z) return c0;
    if (b.y >= b.z) return c1;
    return c2;
  }

  // RULE 2 - SHARPENED: raise each weight to a power, then rescale so they add
  // up to 1 again. Corner colors stay pure longer; mixing squeezes toward the middle.
  if (mode == 2) {
    float power = 4.0;
    vec3 w = pow(max(b, 0.0), vec3(power)); // max: rounding can make a weight a hair below 0
    w = w / (w.x + w.y + w.z);
    return w.x * c0 + w.y * c1 + w.z * c2;
  }

  // RULE 3 - BANDS: round each weight down to a few steps, like a contour map.
  if (mode == 3) {
    float steps = 4.0;
    vec3 w = floor(b * steps) / steps;
    w = w / (w.x + w.y + w.z);
    return w.x * c0 + w.y * c1 + w.z * c2;
  }

  // RULE 4 - WIREFRAME: linear, with dark edges. On an edge the OPPOSITE
  // corner's weight is 0, so the smallest weight = distance to the nearest edge.
  if (mode == 4) {
    vec3 color = b.x * c0 + b.y * c1 + b.z * c2;
    if (min(b.x, min(b.y, b.z)) < 0.02) color = vec3(0.05);
    return color;
  }

  // RULE 5 - RIPPLE: bands of linear and nearest-vertex, as NESTED TRIANGLES
  // that travel inward. (The course moves them with time; we use uRipplePhase,
  // which also speeds up when you spin.)
  if (mode == 5) {
    float rings = 4.0;
    float distanceToEdge = min(b.x, min(b.y, b.z));            // 0 ... 1/3
    float wave = sin(6.2832 * (rings * distanceToEdge * 3.0 - uRipplePhase));
    if (wave > 0.0) return b.x * c0 + b.y * c1 + b.z * c2;       // linear
    if (b.x >= b.y && b.x >= b.z) return c0;                     // nearest
    if (b.y >= b.z) return c1;
    return c2;
  }

  // RULE 6 - GROWING TERRITORY: nearest vertex, but one corner at a time
  // claims more of the triangle, then gives it back. Corner k owns every pixel
  // with weight >= 1 - T; T goes 0.5 → 1.0 → 0.5 during k's 3-second turn.
  if (mode == 6) {
    float turns = uTime / 3.0;
    int k = int(mod(floor(turns), 3.0));             // whose turn: 0, 1, 2, 0, ...
    float upAndDown = 1.0 - abs(2.0 * fract(turns) - 1.0); // 0 → 1 → 0
    float T = 0.5 + 0.5 * upAndDown;
    vec3 corners[3] = vec3[3](c0, c1, c2);
    if (b[k] >= 1.0 - T) return corners[k];          // k's territory
    if (b.x >= b.y && b.x >= b.z) return c0;         // otherwise: nearest
    if (b.y >= b.z) return c1;
    return c2;
  }

  // RULE 7 - GROWING WIREFRAME: rule 4, but the dark edges grow inward until they
  // meet in the center, then shrink back (a 4-second cycle).
  if (mode == 7) {
    float upAndDown = 1.0 - abs(2.0 * fract(uTime / 4.0) - 1.0);
    float threshold = mix(0.02, 1.0 / 3.0, upAndDown);
    vec3 color = b.x * c0 + b.y * c1 + b.z * c2;
    if (min(b.x, min(b.y, b.z)) < threshold) color = vec3(0.05);
    return color;
  }

  // Unknown mode: bright pink, so a missing case is easy to spot.
  return vec3(1.0, 0.0, 1.0);
}

// =============================================================================
// RULE 8 - Y2K: hot pink and yellow stars and chunky asterisks that pop up at
// random spots on the wall, overlap each other, then fade away.
// =============================================================================
const vec3 HOT_PINK = vec3(1.0, 0.08, 0.58);
const vec3 YELLOW   = vec3(1.0, 0.93, 0.12);
const vec3 BLUSH    = vec3(1.0, 0.86, 0.94); // pinkish white

// A random-looking number 0..1 from a 2D input (same input = same output).
// Shaders have no random(), so we scramble the input with sin() and keep the
// digits after the decimal point.
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

mat2 rotate2D(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

// SIGNED DISTANCE FUNCTIONS (SDFs): for a point p, how far it is from the edge of
// a shape. NEGATIVE inside, POSITIVE outside, 0 exactly on the edge. To draw the
// shape, color pixels where the distance is < 0.

// 5-pointed star, points up. r = size, rf = how fat the points are (0.4..0.6).
// (Formula by Inigo Quilez, iquilezles.org, MIT license.)
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x);                          // mirror: only solve half the star
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;    // fold the other points onto this one
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

// A rounded bar centered on the origin: half-length `halfSize.x`, half-width `halfSize.y`.
float sdBar(vec2 p, vec2 halfSize, float roundness) {
  vec2 d = abs(p) - halfSize + roundness;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - roundness;
}

// CHUNKY asterisk: three fat, rounded bars crossing at 60° (six arms).
// The union of shapes is the min() of their distances.
float sdChunkyAsterisk(vec2 p, float size) {
  float d = 1e9;
  for (int i = 0; i < 3; i++) {
    vec2 q = rotate2D(float(i) * PI / 3.0) * p;
    // Fat arms (half-width 24% of the length) with only slightly rounded ends:
    // rounder ends start to look like flower petals instead of an asterisk.
    d = min(d, sdBar(q, vec2(size, size * 0.24), size * 0.06));
  }
  return d;
}

// 1 inside a shape, 0 outside, with a soft 1-pixel edge. fwidth = how much d
// changes across one pixel, so the edge stays crisp at any distance.
float fill(float d) {
  return 1.0 - smoothstep(-fwidth(d), fwidth(d), d);
}

// One LAYER of stickers. The wall is cut into square cells; each cell holds at
// most one sticker at a time. Each sticker lives through a cycle: pop in, stay,
// fade out, then nothing for a while. Every new cycle re-rolls its random
// choices (star or asterisk, color, size, spot, tilt), so stickers keep showing
// up somewhere new.
//
// Returns the sticker's color (rgb) and how much it covers this pixel (a).
vec4 stickerLayer(vec2 P, float approxCellSize, float layer) {
  // Make the cells fit around the ring a WHOLE number of times, so there is no
  // half-cell (and no visible seam) where the wall closes on itself.
  float cellsAround = max(1.0, floor(uCircumference / approxCellSize + 0.5));
  float cellSize = uCircumference / cellsAround;

  vec2 cell = floor(P / cellSize);
  cell.x = mod(cell.x, cellsAround);           // same cell on both sides of the seam
  vec2 fromCenter = P - (floor(P / cellSize) + 0.5) * cellSize; // meters from the cell's center

  // Each cell gets its own rhythm, so stickers don't all blink in sync.
  float seed = hash(cell + layer * 17.31);
  float period = 2.5 + 3.5 * seed;             // seconds per cycle
  float cycleTime = uTime / period + seed * 7.0;
  float cycle = floor(cycleTime);              // which cycle we're in (changes the dice)
  float phase = fract(cycleTime);              // 0..1 through this cycle

  // Only stickers BORN WHILE SPINNING may show. This cycle started at the time
  // where cycleTime was a whole number: uTime / period + seed * 7 = cycle.
  // If that birth time isn't inside a spin window, this sticker never appears,
  // so once you stop, the stickers already out finish fading and nothing new pops up.
  float bornAt = (cycle - seed * 7.0) * period;
  bool bornWhileSpinning =
      (bornAt >= uSpawnWindows.x && bornAt <= uSpawnWindows.y) ||
      (bornAt >= uSpawnWindows.z && bornAt <= uSpawnWindows.w);
  if (!bornWhileSpinning) return vec4(0.0);

  // Fresh dice for this cycle.
  float rollShow  = hash(cell + vec2(cycle * 3.1, layer + 1.0));
  float rollShape = hash(cell + vec2(layer + 2.0, cycle * 5.7));
  float rollColor = hash(cell.yx + vec2(cycle * 1.3, layer * 2.3));
  float rollX     = hash(cell + vec2(cycle * 7.9 + 9.0, layer + 4.0));
  float rollY     = hash(cell.yx + vec2(layer + 6.0, cycle * 2.9));

  // Life of a sticker: pop in (0 - 0.08), stay, fade out (0.5 - 0.75), gone.
  float appear = smoothstep(0.0, 0.08, phase);
  float vanish = 1.0 - smoothstep(0.5, 0.75, phase);
  // How many stickers show depends on the show level: each sticker has a random
  // threshold, and appears once the show level passes it. So spinning slowly
  // fills the wall up, and stopping slowly empties it.
  float allowed = smoothstep(rollShow, rollShow + 0.15, uShowLevel * 1.15);
  float opacity = appear * vanish * allowed;
  if (opacity <= 0.001) return vec4(0.0);

  // Size and spot inside the cell (kept inside, so shapes are never cut off).
  float radius = cellSize * (0.2 + 0.2 * rollX);
  vec2 offset = (vec2(rollX, rollY) * 2.0 - 1.0) * (0.5 * cellSize - radius) * 0.9;

  // "Pop": grow from nothing, overshoot a little, settle (sin bump while appearing).
  float scale = appear * (1.0 + 0.3 * sin(appear * PI));
  vec2 p = (fromCenter - offset) / (radius * max(scale, 0.001)); // shape space: size 1
  p = rotate2D((rollColor - 0.5) * 1.2 + uTime * 0.5 * (rollShape - 0.5)) * p; // tilt + slow turn

  float d = rollShape < 0.55 ? sdStar5(p, 1.0, 0.45) : sdChunkyAsterisk(p, 0.95);

  // Colors: a fill plus an outline in a contrasting color, like a sticker.
  vec3 fillColor    = rollColor < 0.45 ? HOT_PINK : (rollColor < 0.85 ? YELLOW : BLUSH);
  vec3 outlineColor = rollColor < 0.45 ? YELLOW : HOT_PINK;
  float body = fill(d);
  float withOutline = fill(d - 0.12);          // the shape grown by 0.12 = shape + outline
  vec3 color = mix(outlineColor, fillColor, body);
  return vec4(color, withOutline * opacity);
}

vec3 y2k() {
  // This pixel's position on the unrolled wall, in METERS. x is flipped because
  // we look at the ring from the inside, where "around" runs right to left.
  vec2 P = vec2(-vWall.x * uCircumference, vWall.y);

  // Three layers: big stickers at the back, small ones on top. Their cells are
  // different sizes and shifted, so stickers from different layers overlap.
  // "Painter's algorithm": paint back to front, each layer covering the last.
  vec3 color = vec3(0.0);                      // black = no light (additive blending)
  vec4 big    = stickerLayer(P,                     2.2, 0.0);
  vec4 medium = stickerLayer(P + vec2(0.7, 0.45),   1.5, 1.0);
  vec4 small  = stickerLayer(P + vec2(0.31, 1.13),  1.0, 2.0);
  color = mix(color, big.rgb, big.a);
  color = mix(color, medium.rgb, medium.a);
  color = mix(color, small.rgb, small.a);
  return color;
}

void main() {
  vec3 b = vBary;

  // --- Per-triangle rule (course example 6) ---
  // % 2 is the remainder after dividing by 2: 0 for even numbers, 1 for odd.
  bool isEven = (vTriangle % 2) == 0;
  int mode = isEven ? uModeEven : uModeOdd;

  // Y2K paints the whole wall itself and has its own random fade per sticker,
  // so it skips the triangle edges and the per-triangle fade below.
  if (mode == 8) {
    fragColor = vec4(y2k(), 1.0);
    return;
  }

  vec3 color = interpolate(mode, b, vColor0, vColor1, vColor2);

  // --- Glowing edges (optional) ---
  // Black edges vanish in a dark club, so here we ADD white light near edges.
  if (uGlowEdges) {
    float distanceToEdge = min(b.x, min(b.y, b.z));
    float edge = 1.0 - smoothstep(0.0, 0.03, distanceToEdge);
    color += vec3(1.0) * edge * 0.8;
  }

  // --- Fade in from black, one triangle at a time, in a random order ---
  // Each triangle starts to glow when the show level passes its random delay,
  // and takes `softness` of show level to reach full brightness. The (1 + softness)
  // stretch lets even delay 1.0 reach full brightness at show level 1.
  // Fading out runs this backward: last to light up = first to go dark.
  float softness = 0.25;
  float fade = smoothstep(0.0, softness, uShowLevel * (1.0 + softness) - vDelay);

  fragColor = vec4(color * fade, 1.0);
}
