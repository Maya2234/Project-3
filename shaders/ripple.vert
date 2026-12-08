#version 300 es
// ripple.vert — the light-show wall. Same idea as the course's custom-interpolation
// examples (cube-color-alternatives, examples 5 and 6): hand the fragment shader
// the barycentric weights (interpolated), the triangle's three corner colors
// (flat), and the triangle's NUMBER (flat), so even and odd triangles can use
// different rules.

layout(location = 0) in vec3 aPosition; // world space: the wall is built where it stands
layout(location = 1) in vec3 aBary;     // (1,0,0), (0,1,0) or (0,0,1): which corner this vertex is
layout(location = 2) in vec3 aColor0;   // color of the triangle's 1st corner
layout(location = 3) in vec3 aColor1;   // color of the triangle's 2nd corner
layout(location = 4) in vec3 aColor2;   // color of the triangle's 3rd corner
layout(location = 5) in float aDelay;   // this triangle's random turn-on point, 0..1
layout(location = 6) in vec2 aWall;     // wall coordinates: (laps around 0..1, height in m)

uniform mat4 uView;
uniform mat4 uProjection;

out vec3 vBary;          // INTERPOLATED: becomes each pixel's weights (λ0, λ1, λ2)
flat out vec3 vColor0;   // FLAT: passed through untouched, so the fragment
flat out vec3 vColor1;   // shader gets all three raw corner colors and can
flat out vec3 vColor2;   // mix them with its own rule
flat out float vDelay;   // FLAT too: one value for the whole triangle
flat out int vTriangle;  // which triangle this is: 0, 1, 2, ...
out vec2 vWall;          // INTERPOLATED: this pixel's spot on the unrolled wall

void main() {
  vBary = aBary;
  vColor0 = aColor0;
  vColor1 = aColor1;
  vColor2 = aColor2;
  vDelay = aDelay;
  vWall = aWall;

  // gl_VertexID is built in: the number of the vertex being processed (0, 1, 2, ...).
  // We draw with drawArrays and every triangle has its own 3 vertices, so
  // vertices 0-2 are triangle 0, 3-5 are triangle 1, and so on.
  // Integer division throws away the remainder: 5 / 3 = 1.
  vTriangle = gl_VertexID / 3;

  // No model matrix: the wall's vertices are already in world space and it never
  // moves. It is fixed to the ROOM, so when you spin it sweeps past you.
  gl_Position = uProjection * uView * vec4(aPosition, 1.0);
}
