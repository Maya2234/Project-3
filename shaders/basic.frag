#version 300 es
// basic.frag — decides the color of each pixel.
//
// Lighting model:  ambient + Lambert diffuse + Blinn-Phong specular
//                  + environment reflection weighted by Fresnel,
//                  all computed in LINEAR light, then tone mapped and gamma corrected.
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;   // interpolated normals are no longer unit length: normalize() before use
in vec3 vWorldPosition;

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform float uTime;

// Point lights, world space. [0] = room light (fixed), [1] = follow spot (orbits with you).
const int NUM_LIGHTS = 2;
uniform vec3 uLightPositions[NUM_LIGHTS];
uniform vec3 uLightColors[NUM_LIGHTS];
uniform float uAmbient;
uniform vec3 uCameraPosition;  // world space: where the eye is

// Material (see MATERIALS in main.js)
uniform float uMetallic;
uniform float uSpecular;
uniform float uShininess;
uniform float uReflectivity;
uniform float uRoughness;     // 0 = mirror-sharp reflections, higher = blurrier (satin, matte)

out vec4 fragColor;

const float PI = 3.14159265;

// Signed difference between two angles, wrapped into [-PI, PI].
float angleDiff(float a, float b) {
  return atan(sin(a - b), cos(a - b));
}

// -----------------------------------------------------------------------------
// The surroundings, as seen in direction R (world space), in LINEAR light.
//
// A mirror-like surface shows whatever lies in the direction the view bounces
// off it. Real engines look that up in an environment map (a 360° photo).
// We paint a simple photo studio with math instead. Like the reference photo,
// it has BIG soft areas of light and dark; that is what gives chrome its broad
// bright and dark bands. (Thin strips in a black room look fake.)
//
// Values above 1.0 are allowed ("HDR"): a softbox is far brighter than a wall.
// Tone mapping in main() squeezes everything back into the 0..1 a screen can show.
//
// The light-show wall is a mesh, so it can't be looked up here by direction.
// Reflecting it would take a cube map (render the room into 6 textures) — a later step.
// -----------------------------------------------------------------------------
const float KEY_DIRECTION = 0.67; // compass angle of the main light (matches the light in main.js)

vec3 environment(vec3 R) {
  float compass = atan(R.x, R.z); // which way around the room R points
  float y = R.y;                  // how far up (+1) or down (-1) it points

  // Walls: grey, a bit brighter near the horizon.
  vec3 color = vec3(0.10, 0.10, 0.12) * (0.5 + 0.8 * (1.0 - abs(y)));

  // Key light: a tall, wide softbox on the side of the main light. Very bright.
  float key = 1.0 - smoothstep(0.25, 0.6, abs(angleDiff(compass, KEY_DIRECTION)));
  key *= smoothstep(-0.9, -0.6, y) * (1.0 - smoothstep(0.6, 0.85, y)); // floor-to-ceiling softbox
  color += vec3(1.0, 0.96, 0.9) * key * 5.0;

  // Fill light: dimmer, wider, cooler, on the opposite side.
  float fill = 1.0 - smoothstep(0.4, 1.0, abs(angleDiff(compass, KEY_DIRECTION + PI)));
  fill *= smoothstep(-0.8, -0.5, y) * (1.0 - smoothstep(0.5, 0.8, y));
  color += vec3(0.7, 0.8, 1.0) * fill * 0.8;

  // Floor (below the horizon): mostly dark and neutral, with only a hint of the
  // warm stage. Too much brown here makes chrome look like wood.
  float below = 1.0 - smoothstep(-0.25, -0.05, y); // 1 when looking down, 0 when looking up
  vec3 floorColor = mix(vec3(0.07, 0.055, 0.045), vec3(0.02), smoothstep(-0.9, -0.3, y));
  color = mix(color, floorColor + color * 0.5, below);

  // Ceiling glow straight above.
  color += vec3(0.4) * smoothstep(0.85, 1.0, y);
  return color;
}

// -----------------------------------------------------------------------------
// Tone mapping: real light ranges from dim walls (0.05) to blazing lights (5+).
// A screen only shows 0..1. Simply clipping turns highlights into flat white
// blobs; this curve (an approximation of the film-industry "ACES" curve) rolls
// bright values off gently, the way a camera does.
// -----------------------------------------------------------------------------
vec3 toneMapACES(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  // --- Linear light ---
  // Image files are stored in "sRGB": brightness values are bent so 8 bits look
  // smooth to the eye. Lighting math (adding and multiplying light) is only
  // correct on LINEAR values, so we undo that bend first: pow(c, 2.2).
  vec3 texel = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;
  vec3 baseColor = pow(texel, vec3(2.2));

  // Vectors that don't depend on the light (unit length, world space):
  vec3 N = normalize(vWorldNormal);                     // which way the surface faces
  vec3 V = normalize(uCameraPosition - vWorldPosition); // toward the eye

  // --- Fresnel (Schlick's approximation) ---
  // Every surface reflects MORE at glancing angles: look straight down at a lake
  // and you see the bottom; look across it and you see the sky. F0 is how much a
  // surface reflects when viewed head-on: about 4% for wood or plastic, and the
  // metal's own color for metals.
  vec3 F0 = mix(vec3(0.04), baseColor, uMetallic);
  float cosView = max(dot(N, V), 0.0);
  vec3 fresnel = F0 + (1.0 - F0) * pow(1.0 - cosView, 5.0);

  // --- Reflection: mirror the surroundings ---
  vec3 R = reflect(-V, N); // bounce the eye ray off the surface

  // GLOSSY (BLURRY) REFLECTIONS: a perfect mirror reflects exactly one direction.
  // A slightly rough surface (satin paint, brushed metal) is covered in tiny bumps
  // that each bounce the ray a little differently, so it sees a small cone of
  // directions mixed together. We fake that by averaging the environment in
  // several directions around R; uRoughness sets how wide that cone is.
  vec3 envColor = environment(R);
  if (uRoughness > 0.0) {
    // Two directions perpendicular to R, to tilt R around in a ring.
    vec3 side = normalize(cross(R, abs(R.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 up = cross(side, R);
    const int SAMPLES = 12;
    for (int i = 0; i < SAMPLES; i++) {
      float a = float(i) * 6.2831853 / float(SAMPLES);
      float spread = uRoughness * (i % 2 == 0 ? 1.0 : 0.5); // two rings: inner and outer
      envColor += environment(normalize(R + (cos(a) * side + sin(a) * up) * spread));
    }
    envColor /= float(SAMPLES + 1);
  }
  vec3 reflection = envColor * fresnel * uReflectivity;

  // --- Metals have no diffuse color: all their color is in the reflection ---
  vec3 diffuseColor = baseColor * (1.0 - uMetallic);

  vec3 color = diffuseColor * uAmbient + reflection;

  // --- Each light adds its own diffuse and specular. Light simply adds up. ---
  for (int i = 0; i < NUM_LIGHTS; i++) {
    vec3 L = normalize(uLightPositions[i] - vWorldPosition); // toward this light
    vec3 H = normalize(L + V);                               // halfway between light and eye

    // Diffuse (Lambert): light scattered equally in all directions
    float diffuse = max(dot(N, L), 0.0);
    // Specular (Blinn-Phong): the shiny highlight
    float specular = diffuse > 0.0 ? pow(max(dot(N, H), 0.0), uShininess) : 0.0;

    color += diffuseColor * diffuse * uLightColors[i]
           + fresnel * specular * uSpecular * uLightColors[i] * 4.0;
  }

  // --- Back to the screen ---
  color = toneMapACES(color);         // squeeze HDR into 0..1 gracefully
  color = pow(color, vec3(1.0 / 2.2)); // re-apply the sRGB bend the monitor expects (gamma)

  fragColor = vec4(color, 1.0);
}
