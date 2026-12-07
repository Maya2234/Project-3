// kaleidoscope.glsl — the light show, shared by background.frag and basic.frag.
// main.js pastes this file in where a shader has the line "//#include kaleidoscope".
//
// Everything is in LINEAR, HDR light (values may go above 1.0); each shader
// tone maps and gamma corrects at the very end.

const float K_PI = 3.14159265;
const float K_TAU = 6.28318531;

// A smooth rainbow-like palette from cosine waves: each of R, G, B is a cosine
// shifted by a third of a turn, so as t increases the color cycles through hues.
// (Technique popularized by Inigo Quilez: color = a + b * cos(2π (c·t + d)).)
vec3 palette(float t) {
  return vec3(0.5) + vec3(0.5) * cos(K_TAU * (t + vec3(0.0, 0.33, 0.67)));
}

// 2D rotation matrix.
mat2 rotate2D(float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, -s, s, c);
}

// -----------------------------------------------------------------------------
// A kaleidoscope pattern around the 2D point p (p = (0,0) is the center).
//
// HOW A KALEIDOSCOPE WORKS: two mirrors at an angle reflect one small wedge of
// the image over and over around a circle. In a shader we do the reverse: for
// each pixel we FOLD its angle back into the one original wedge, mirroring every
// other copy, and then draw the pattern only for that wedge. Every wedge shows
// the same thing, so the result is perfectly symmetric.
// -----------------------------------------------------------------------------
const float WEDGES = 8.0;

vec3 kaleidoscope(vec2 p, float time, float spin) {
  // 1. Polar coordinates: distance from the center and angle around it.
  float r = length(p);
  float angle = atan(p.y, p.x);

  // 2. The fold: wrap the angle into one wedge with mod(), then mirror it with
  //    abs() so neighboring wedges are reflections of each other (like mirrors).
  float wedge = K_TAU / WEDGES;
  angle = mod(angle, wedge);
  angle = abs(angle - wedge * 0.5);
  vec2 q = r * vec2(cos(angle), sin(angle)); // back to x, y inside the wedge

  // 3. The pattern: fold space a few more times (abs = mirror) while rotating.
  //    Each pass multiplies the detail, which gives the crystal-like look.
  //    Spinning adds extra twist, so the show reacts to your movement.
  vec3 color = vec3(0.0);
  float t = time * 0.15;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    q = abs(q) - 0.32;
    q = rotate2D(t + fi * 0.7 + spin * 0.25) * q;
    float d = length(q);
    // Bright thin rings where sin(...) crosses zero: 0.01 / |sin| spikes there.
    float rings = 0.01 / max(abs(sin(d * 8.0 - time * 1.2) / 8.0), 0.002);
    color += palette(d + t + fi * 0.2 + r * 0.4) * pow(rings, 1.2) * 0.12;
  }

  // 4. Fade out toward the edge so each kaleidoscope is a glowing disc.
  return color * (1.0 - smoothstep(0.6, 1.15, r));
}

// -----------------------------------------------------------------------------
// The light show as seen in world DIRECTION dir (unit vector).
//
// The room is ringed with SCREENS kaleidoscopes at eye level, like giant
// projections on the club walls. We find which screen dir points at and where
// on it, using the compass angle around the room (theta) and the height angle
// (phi), and draw the kaleidoscope there.
//
// Because this depends only on world direction, the background (and the pole's
// reflection of it) is fixed to the room: spinning sweeps it past you.
// -----------------------------------------------------------------------------
const float SCREENS = 5.0;

vec3 lightShow(vec3 dir, float time, float spin) {
  float theta = atan(dir.x, dir.z);          // compass angle around the room, -π..π
  float phi = asin(clamp(dir.y, -1.0, 1.0)); // up/down angle, -π/2..π/2

  // Which screen? Cut the circle into SCREENS slices and find this slice's center.
  float slice = K_TAU / SCREENS;
  float center = (floor(theta / slice) + 0.5) * slice;

  // Position on that screen: sideways and up, measured from its center.
  // cos(phi) keeps screens from stretching sideways when looking up or down.
  vec2 p = vec2((theta - center) * cos(phi), phi - 0.12) * 1.9;

  // Give every screen its own timing, so they don't all look identical.
  vec3 color = kaleidoscope(p, time + center * 2.0, spin);

  // Faster spin = brighter show.
  color *= 1.0 + abs(spin) * 0.35;

  // Nothing below the floor line or straight up.
  color *= smoothstep(-0.35, -0.1, dir.y) * (1.0 - smoothstep(0.75, 1.0, dir.y));
  return color;
}
