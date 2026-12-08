#version 300 es
// ripple.frag — colors the light-show wall.
//
// Rules 0-7 are the interpolation rules from the course examples
// (cube-color-alternatives, examples 5 "custom interpolation" and 6 "per-triangle
// rules"). Like example 6, EVEN triangles use one rule and ODD triangles another,
// picked with the radio buttons on the page. On our wall, triangles alternate
// point-up / point-down, so the two rules form a checkerboard.
//
// Rule 8 (Y2K graffiti) ignores the triangles: it covers the whole wall with stars and
// chunky asterisks that keep fading in while you spin, until the wall is fully
// covered, then fade once you stop.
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
uniform float uSpinTime;      // rule 8: seconds spent spinning since the wall was last dark
uniform float uGraffitiLevel;      // rule 8: 1 while spinning, drains to 0 after you stop (the fade-out)
uniform float uFillSeconds;   // rule 8: seconds of spinning until the wall is completely covered
uniform float uLayoutSeed;    // rule 8: changes each time a spin starts from a dark wall = new arrangement

const float GRAFFITI_FADE_IN_SECONDS = 3.5; // how long each graffiti element takes to fade in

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
// RULE 8 - Y2K GRAFFITI: hot pink and yellow stars and chunky asterisks of many sizes
// keep fading in at random spots while you spin and pile up on top of each other,
// while a pink wallpaper fills in behind them until no black is left. Everything
// stays as long as you keep spinning, and fades away once you stop.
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

// How big one screen pixel is on the wall, in meters. Set ONCE at the top of
// graffiti(), before any if/return.
//
// Why not just call fwidth() wherever we need it? The GPU computes fwidth() by
// comparing each pixel with its neighbors in a 2x2 block. That only works if
// all four pixels run the same code. Inside sticker() pixels take different
// branches (an early return here, a skipped sticker there), so fwidth() there
// returned garbage, which showed up as thin dotted dark lines along the
// triangle edges. Measuring once, while every pixel still runs the same code,
// avoids that.
float pixelMeters = 0.0;

// 1 inside a shape, 0 outside, with a soft one-pixel edge so it isn't jagged.
// d is the shape's signed distance in its own units, where 1 unit = `unitMeters`
// on the wall; dividing turns the pixel size into those units.
float fill(float d, float unitMeters) {
  float edge = pixelMeters / unitMeters;
  return 1.0 - smoothstep(-edge, edge, d);
}

// How visible a graffiti element is right now (0..1), given:
//   arrival  - seconds of spinning after which it starts to fade in
//   outRoll  - its random place in the fade-out order (0..1)
// While you spin, uSpinTime keeps counting up, so elements keep arriving one by
// one and STAY. After you stop, uGraffitiLevel drains from 1 to 0, and each element
// fades out when it drops below its own random threshold: an irregular fade-out.
float graffitiVisibility(float arrival, float outRoll) {
  float fadeIn  = smoothstep(arrival, arrival + GRAFFITI_FADE_IN_SECONDS, uSpinTime);
  float fadeOut = smoothstep(outRoll, outRoll + 0.15, uGraffitiLevel * 1.15);
  return fadeIn * fadeOut;
}

// One sticker: the one belonging to grid cell `cell` of layer `layer`.
// `fromCenter` = this pixel's offset from that cell's center, in meters.
//
// A sticker's random choices (is there one at all, when it arrives, star or
// asterisk, color, size, spot) come from hashing its cell, its layer and the
// layout number, so they stay the SAME for the whole spin. A new spin (from a
// dark wall) gets a new layout number, so the arrangement is different every time.
//
// Returns the sticker's color (rgb) and how much it covers this pixel (a).
vec4 sticker(vec2 cell, vec2 fromCenter, float cellSize, float layer,
             float keepChance, float sizeMin, float sizeMax) {
  vec2 key = cell + vec2(layer * 17.31, uLayoutSeed * 3.7);

  // Not every cell gets a sticker, so the layers don't turn into solid paint.
  if (hash(key + 0.5) > keepChance) return vec4(0.0);

  float rollArrive = hash(key + vec2(1.3, 7.1));  // WHEN it arrives
  float rollOut    = hash(key + vec2(3.8, 0.6));  // when it leaves after you stop
  float rollShape  = hash(key + vec2(2.9, 3.3));
  float rollColor  = hash(key.yx + vec2(5.1, 1.7));
  float rollSize   = hash(key + vec2(8.3, 4.4));
  float rollX      = hash(key.yx + vec2(6.7, 9.2));
  float rollY      = hash(key + vec2(4.6, 2.5));

  // Arrival times are spread evenly over the whole fill-up time, so new
  // stickers keep fading in for as long as you spin.
  float opacity = graffitiVisibility(rollArrive * uFillSeconds, rollOut);
  if (opacity <= 0.001) return vec4(0.0);

  // Size and spot. Stickers may be BIGGER than their cell and hang over the
  // edge; stickerLayer() checks the neighboring cells too, so they aren't cut off.
  // Shapes stay upright: no rotation.
  float radius = cellSize * mix(sizeMin, sizeMax, rollSize);
  vec2 offset = (vec2(rollX, rollY) - 0.5) * cellSize * 0.6;
  vec2 p = (fromCenter - offset) / radius;        // shape space: size 1

  float d = rollShape < 0.55 ? sdStar5(p, 1.0, 0.45) : sdChunkyAsterisk(p, 0.95);

  // Colors: a fill plus an outline in a contrasting color, like a sticker.
  vec3 fillColor    = rollColor < 0.45 ? HOT_PINK : (rollColor < 0.85 ? YELLOW : BLUSH);
  vec3 outlineColor = rollColor < 0.45 ? YELLOW : HOT_PINK;
  float body = fill(d, radius);                // shape units: 1 = the sticker's radius
  float withOutline = fill(d - 0.12, radius);  // the shape grown by 0.12 = shape + outline
  vec3 color = mix(outlineColor, fillColor, body);
  return vec4(color, withOutline * opacity);
}

// One LAYER of stickers. The wall is cut into square cells, each with at most one
// sticker. A sticker can be bigger than its cell, so for each pixel we check its
// own cell AND the 8 cells around it, and paint any of their stickers that reach here.
vec4 stickerLayer(vec2 P, float approxCellSize, float layer,
                  float keepChance, float sizeMin, float sizeMax) {
  // Make the cells fit around the ring a WHOLE number of times, so there is no
  // half-cell (and no visible seam) where the wall closes on itself.
  float cellsAround = max(1.0, floor(uCircumference / approxCellSize + 0.5));
  float cellSize = uCircumference / cellsAround;
  vec2 baseCell = floor(P / cellSize);

  vec4 result = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 cell = baseCell + vec2(dx, dy);
      vec2 fromCenter = P - (cell + 0.5) * cellSize;   // meters from that cell's center
      cell.x = mod(cell.x, cellsAround);               // same cell on both sides of the seam
      vec4 s = sticker(cell, fromCenter, cellSize, layer, keepChance, sizeMin, sizeMax);
      result.rgb = mix(result.rgb, s.rgb, s.a);        // paint over what's there
      result.a = max(result.a, s.a);
    }
  }
  return result;
}

// The WALLPAPER: square tiles that fade in one by one in the second half of the
// fill-up time, each a solid color with a star in the middle. Once every tile
// has arrived, no black background is left: the wall is completely covered.
vec4 wallpaper(vec2 P) {
  float approxTile = 1.25;                     // meters
  float tilesAround = max(1.0, floor(uCircumference / approxTile + 0.5));
  float tile = uCircumference / tilesAround;   // whole number of tiles around: no seam

  vec2 cell = floor(P / tile);
  vec2 fromCenter = P - (cell + 0.5) * tile;
  cell.x = mod(cell.x, tilesAround);
  vec2 key = cell + vec2(91.7, uLayoutSeed * 3.7);

  // Tiles arrive between 40% and 100% of the fill-up time, in a random order.
  float arrival = (0.4 + 0.6 * hash(key)) * uFillSeconds;
  float opacity = graffitiVisibility(arrival, hash(key + 5.3));
  if (opacity <= 0.001) return vec4(0.0);

  // Checkerboard of hot pink and blush tiles, each with a contrasting star.
  bool pinkTile = mod(cell.x + cell.y, 2.0) == 0.0;
  vec3 background = pinkTile ? HOT_PINK : BLUSH;
  vec3 starColor  = pinkTile ? YELLOW : HOT_PINK;
  float starSize = tile * 0.32;
  float star = fill(sdStar5(fromCenter / starSize, 1.0, 0.45), starSize);
  return vec4(mix(background, starColor, star), opacity);
}

vec3 graffiti() {
  // This pixel's position on the unrolled wall, in METERS. x is flipped because
  // we look at the ring from the inside, where "around" runs right to left.
  vec2 P = vec2(-vWall.x * uCircumference, vWall.y);

  // Measure the pixel size here, before any branching (see pixelMeters above).
  // fwidth(P) = how far P moves across one pixel, in x plus in y.
  pixelMeters = 0.5 * length(fwidth(P));

  // Painted back to front ("painter's algorithm"): the wallpaper at the very
  // back, then giant stickers, then smaller and smaller ones on top. The sticker
  // layers' cells are different sizes and shifted, so stickers overlap.
  //                        position              cell m  layer  keep  min size  max size (x cell)
  vec4 giant  = stickerLayer(P,                    4.0,   0.0,   0.55, 0.35,     0.6);
  vec4 big    = stickerLayer(P + vec2(0.9, 0.6),   2.2,   1.0,   0.6,  0.3,      0.55);
  vec4 medium = stickerLayer(P + vec2(0.7, 0.45),  1.5,   2.0,   0.6,  0.25,     0.5);
  vec4 small  = stickerLayer(P + vec2(0.31, 1.13), 1.0,   3.0,   0.6,  0.25,     0.45);
  vec4 paper  = wallpaper(P);

  vec3 color = vec3(0.0);                      // black = no light (additive blending)
  color = mix(color, paper.rgb, paper.a);
  color = mix(color, giant.rgb, giant.a);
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

  // Graffiti paints the whole wall itself and has its own random fade per sticker,
  // so it skips the triangle edges and the per-triangle fade below.
  if (mode == 8) {
    fragColor = vec4(graffiti(), 1.0);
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
