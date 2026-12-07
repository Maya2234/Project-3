#version 300 es
// background.frag — colors every background pixel by the world direction it looks toward.
precision highp float;

in vec2 vScreen;

uniform mat4 uInverseViewProjection; // screen → world (inverse of projection * view)
uniform vec3 uCameraPosition;
uniform float uTime;
uniform float uSpin;

out vec4 fragColor;

//#include kaleidoscope

vec3 toneMapACES(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  // Un-project: take this pixel on the far plane (z = 1) back into world space.
  // The direction from the eye to that point is the direction this pixel sees.
  vec4 farPoint = uInverseViewProjection * vec4(vScreen, 1.0, 1.0);
  vec3 dir = normalize(farPoint.xyz / farPoint.w - uCameraPosition);

  // A very dark room, slightly lighter at the horizon, plus the light show.
  vec3 color = vec3(0.004, 0.004, 0.008) * (1.0 + 2.0 * (1.0 - abs(dir.y)));
  color += lightShow(dir, uTime, uSpin);

  color = toneMapACES(color);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
