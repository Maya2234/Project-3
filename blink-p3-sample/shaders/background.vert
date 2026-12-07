#version 300 es
// background.vert — one triangle big enough to cover the whole screen.
//
// No vertex buffer: gl_VertexID is 0, 1, 2 and we compute the corners from it:
//   0 → (-1, -1)   1 → (3, -1)   2 → (-1, 3)
// That triangle contains the whole visible square from (-1,-1) to (1,1); the
// parts outside the screen are simply clipped away.

out vec2 vScreen; // this pixel's position on screen, -1..1 in x and y

void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); // (0,0), (2,0), (0,2)
  vScreen = corner * 2.0 - 1.0;
  gl_Position = vec4(vScreen, 0.0, 1.0);
}
