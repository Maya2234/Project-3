// main.js — Project 3: "Pole". You stand on a stage holding a pole.
//
// Read top to bottom: SCENE lists what's in the world, main() runs the startup
// steps in order, setUpControls() wires up the arrows, and render() draws one frame.

import { parseOBJ } from './obj-loader.js';
import {
  loadText, loadImage, showError, getWebGL2Context, resizeCanvasToDisplaySize,
  createProgram, getUniforms, createAttributeBuffer, createIndexBuffer, createTexture,
  OrbitCamera,
} from './helpers.js';
import {
  createCylinder, createLathe, arc, createCheckerImage, createSolidImage, createBrushedMetalImage,
} from './meshes.js';
import { PoleCamera } from './pole-camera.js';

const { mat3, mat4 } = glMatrix;

// -----------------------------------------------------------------------------
// The scene. Units are meters; the stage floor is centered on the origin and
// the pole runs up the y axis.
//
// Each object either:
//   * is GENERATED in code:  mesh: () => createCylinder(...), texture: () => <image or canvas>
//   * or is LOADED from Blender:  obj: 'models/stage.obj', texture: 'models/stage.png'
//
// The cylinders below are placeholders. When your Blender model is ready,
// replace an entry with the obj/texture form, e.g.
//   { name: 'stage', obj: 'models/stage.obj', texture: 'models/stage_albedo.png', position: [0, 0, 0] },
// -----------------------------------------------------------------------------
const STAGE_HEIGHT = 0.25;
const POLE_LENGTH = 3.0;
const POLE_RADIUS = 0.025; // 50 mm pole, a common real size

// Half-outline [radius, y] of the pole's floor base, in meters, spun around the
// pole with createLathe(). From the bottom center outward:
//   flat bottom → rounded rim → flat top → a dome that narrows onto the pole.
const BASE_PROFILE = [
  [0, 0],
  ...arc(0.085, 0.007, 0.007, -90, 90, 8),   // rounded rim, 17 cm wide disc, 14 mm thick
  [0.05, 0.014],
  [0.044, 0.02], [0.038, 0.032], [0.033, 0.048], [0.029, 0.064], [0.027, 0.078],
  [POLE_RADIUS + 0.0005, 0.09],                 // meets the pole
];

// MATERIALS describe how a surface reacts to light (used by basic.frag):
//   metallic:     0 = wood/plastic (colored diffuse, white highlights)
//                 1 = metal (no diffuse; highlights and reflections tinted by its color)
//   specular:     how bright the shiny highlight is
//   shininess:    the Blinn-Phong exponent: higher = smaller, sharper highlight (more polished)
//   reflectivity: how much of the surroundings the surface mirrors (Fresnel decides
//                 the rest: non-metals only reflect strongly at glancing angles)
const MATERIALS = {
  wood:   { metallic: 0.0, specular: 0.15, shininess: 16,  reflectivity: 0.6 },
  chrome: { metallic: 1.0, specular: 1.0,  shininess: 300, reflectivity: 1.0 },
};

const SCENE = [
  {
    name: 'stage',
    mesh: () => createCylinder({ radius: 1.5, height: STAGE_HEIGHT, segments: 96, uvRepeat: [12, 0.25] }),
    texture: () => createCheckerImage('#6b4428', '#4a2e1a'),
    material: MATERIALS.wood,
    position: [0, 0, 0],
  },
  {
    name: 'pole',
    // More segments = rounder silhouette and smoother reflections on a shiny surface.
    mesh: () => createCylinder({ radius: POLE_RADIUS, height: POLE_LENGTH, segments: 96 }),
    texture: () => createBrushedMetalImage(), // silver with grain and smudges that turn with the pole
    material: MATERIALS.chrome,
    position: [0, STAGE_HEIGHT, 0], // standing on top of the stage
    spinsWithYou: true,             // a "spin pole": it turns with you, see render()
  },
  {
    name: 'floor base',
    mesh: () => createLathe(BASE_PROFILE, 96),
    texture: () => createSolidImage('#d4d7dc'),
    material: MATERIALS.chrome,
    position: [0, STAGE_HEIGHT, 0],
    // The base is bolted to the stage: it does NOT spin.
  },
  {
    name: 'ceiling mount',
    mesh: () => createLathe(BASE_PROFILE, 96), // the same shape...
    texture: () => createSolidImage('#d4d7dc'),
    material: MATERIALS.chrome,
    position: [0, STAGE_HEIGHT + POLE_LENGTH, 0],
    scale: [1, -1, 1], // ...mirrored upside down by a negative y scale
  },
];

// Must match the layout(location = N) numbers in shaders/basic.vert.
const ATTRIB = { position: 0, normal: 1, texCoord: 2 };

const BACKGROUND_COLOR = [0.03, 0.03, 0.05, 1.0];
const FIELD_OF_VIEW = (60 * Math.PI) / 180; // wider than the starter's 45°: feels more first-person

// Two point lights (the shader loops over NUM_LIGHTS = 2, see basic.frag):
//
// ROOM LIGHT: hangs above the stage, fixed in the WORLD. When you spin, its
// highlight slides across the pole: proof that you are moving.
//
// FOLLOW SPOT: like the spotlight an operator keeps aimed at a performer. It is
// defined relative to YOU: it sits behind you and orbits the pole at your angle,
// so its highlight stays put on the pole in front of you while the room streams past.
const ROOM_LIGHT = { position: [1.2, 4.0, 1.5], color: [1.0, 0.95, 0.85] };
const FOLLOW_SPOT = {
  color: [0.75, 0.8, 1.0], // cool white, so you can tell its highlight from the warm room light
  distance: 3.0,           // meters from the pole
  height: 4.2,             // meters above the floor
  angleOffset: 0.35,       // radians: a little to your right, so its highlight isn't dead center
};
const AMBIENT = 0.12; // a little light everywhere, so shadowed sides aren't pitch black

/** World position of the follow spot: same idea as the camera, an orbit at your angle. */
function followSpotPosition(cameraAngle) {
  const a = cameraAngle + FOLLOW_SPOT.angleOffset;
  return [Math.sin(a) * FOLLOW_SPOT.distance, FOLLOW_SPOT.height, Math.cos(a) * FOLLOW_SPOT.distance];
}

const TIME_WRAP_SECONDS = 1000; // see the starter's note: keeps uTime precise

// -----------------------------------------------------------------------------
// State shared between the functions below
// -----------------------------------------------------------------------------
let gl;
let program;            // draws the scene objects (basic.vert + basic.frag)
let uniforms;
let backgroundProgram;  // draws the light show behind everything (background.vert + background.frag)
let backgroundUniforms;
let poleCamera;      // first-person camera (the real experience)
let orbitCamera;     // free camera for debugging: look at the scene from outside
let useOrbitCamera = false;
let objects = [];    // uploaded scene objects: { name, vao, indexCount, texture, hasUVs, modelMatrix, normalMatrix }
let lastTimeMs = null;

// -----------------------------------------------------------------------------
// Startup
// -----------------------------------------------------------------------------
main().catch(showError);

async function main() {
  const canvas = document.getElementById('canvas');
  gl = getWebGL2Context(canvas);
  gl.enable(gl.DEPTH_TEST);

  const [vertexSource, fragmentSource, bgVertexSource, bgFragmentSource, kaleidoscopeSource] =
    await Promise.all([
      loadText('shaders/basic.vert'),
      loadText('shaders/basic.frag'),
      loadText('shaders/background.vert'),
      loadText('shaders/background.frag'),
      loadText('shaders/kaleidoscope.glsl'),
    ]);

  // GLSL has no #include. Both fragment shaders need the light show code (the
  // background draws it, the pole reflects it), so we paste the shared file in
  // where each shader has the marker line. One copy of the code, used twice.
  const include = (source) => source.replace('//#include kaleidoscope', kaleidoscopeSource);

  program = createProgram(gl, vertexSource, include(fragmentSource));
  uniforms = getUniforms(gl, program, [
    'uModel', 'uView', 'uProjection', 'uNormalMatrix',
    'uTexture', 'uHasTexture', 'uFallbackColor', 'uTime', 'uSpin',
    'uLightPositions', 'uLightColors', 'uAmbient', 'uCameraPosition',
    'uMetallic', 'uSpecular', 'uShininess', 'uReflectivity',
  ]);

  backgroundProgram = createProgram(gl, bgVertexSource, include(bgFragmentSource));
  backgroundUniforms = getUniforms(gl, backgroundProgram, [
    'uInverseViewProjection', 'uCameraPosition', 'uTime', 'uSpin',
  ]);

  poleCamera = new PoleCamera();
  orbitCamera = new OrbitCamera(canvas);
  orbitCamera.target[1] = 1.2; // orbit around the middle of the pole, not the floor

  // Load every scene object at the same time and wait for all of them.
  setStatus('Loading scene…');
  objects = await Promise.all(SCENE.map(loadSceneObject));

  setUpControls();
  requestAnimationFrame(render);
}

// -----------------------------------------------------------------------------
// Loading scene objects
// -----------------------------------------------------------------------------

async function loadSceneObject(entry) {
  let mesh;
  let image;
  if (entry.obj) {
    const [objText, loadedImage] = await Promise.all([loadText(entry.obj), loadImage(entry.texture)]);
    // normalize: false keeps Blender's real sizes (meters) instead of squashing into [-1, 1].
    mesh = parseOBJ(objText, { normalize: false });
    image = loadedImage;
  } else {
    mesh = entry.mesh();
    image = entry.texture();
  }

  // The MODEL matrix places this object in the world (object space → world space).
  // placementMatrix is the fixed part (where it stands). Objects that spin get a
  // rotation multiplied on top of it every frame in render().
  // placement = translation * scale: scale the object around its own origin first, then move it.
  const placementMatrix = mat4.fromTranslation(mat4.create(), entry.position ?? [0, 0, 0]);
  mat4.scale(placementMatrix, placementMatrix, entry.scale ?? [1, 1, 1]);
  const modelMatrix = mat4.clone(placementMatrix);
  // Normals need the inverse transpose of the model matrix (see the starter's note).
  const normalMatrix = mat3.normalFromMat4(mat3.create(), modelMatrix);

  return {
    name: entry.name,
    ...uploadMesh(mesh, image),
    material: entry.material ?? MATERIALS.wood,
    spinsWithYou: entry.spinsWithYou ?? false,
    placementMatrix, modelMatrix, normalMatrix,
  };
}

/** Copy mesh data and the texture image into GPU memory. */
function uploadMesh(mesh, image) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [
    createAttributeBuffer(gl, ATTRIB.position, mesh.positions, 3),
    createAttributeBuffer(gl, ATTRIB.normal, mesh.normals, 3),
    createAttributeBuffer(gl, ATTRIB.texCoord, mesh.uvs, 2),
    createIndexBuffer(gl, mesh.indices),
  ];
  gl.bindVertexArray(null);

  return {
    vao,
    buffers,
    indexCount: mesh.indices.length,
    texture: createTexture(gl, image),
    hasUVs: mesh.hasUVs,
  };
}

// -----------------------------------------------------------------------------
// Controls: keyboard arrows and the on-screen arrow pad do the same thing.
// -----------------------------------------------------------------------------

function setUpControls() {
  const held = { left: false, right: false, up: false, down: false };

  // Turn "which arrows are held" into the camera's -1 / 0 / +1 inputs.
  const sync = () => {
    poleCamera.input.spin = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    poleCamera.input.climb = (held.up ? 1 : 0) - (held.down ? 1 : 0);
    if (held.up) poleCamera.requestReturn(); // a tap on ↑ while away is enough
    document.querySelectorAll('#pad button').forEach((b) => {
      b.classList.toggle('active', held[b.dataset.dir]);
    });
  };

  const KEY_TO_DIR = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  window.addEventListener('keydown', (e) => {
    const dir = KEY_TO_DIR[e.key];
    if (dir) { held[dir] = true; sync(); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') poleCamera.reset();
  });
  window.addEventListener('keyup', (e) => {
    const dir = KEY_TO_DIR[e.key];
    if (dir) { held[dir] = false; sync(); }
  });
  // If the window loses focus while a key is down, we never get its keyup.
  window.addEventListener('blur', () => { Object.keys(held).forEach((k) => { held[k] = false; }); sync(); });

  // On-screen pad: press and hold, like a key.
  document.querySelectorAll('#pad button').forEach((button) => {
    const dir = button.dataset.dir;
    const release = () => { held[dir] = false; sync(); };
    button.addEventListener('pointerdown', (e) => {
      held[dir] = true; sync();
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
  });

  const orbitToggle = document.getElementById('debug-orbit');
  orbitToggle.addEventListener('change', () => { useOrbitCamera = orbitToggle.checked; });
}

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

// -----------------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------------

/**
 * Draw the light show as a full-screen backdrop.
 *
 * One big triangle covers the whole screen (no vertex buffer needed: the vertex
 * shader makes its corners from gl_VertexID). For every pixel, the fragment
 * shader works out which DIRECTION in the world that pixel looks toward, and
 * colors it by direction. So the backdrop is attached to the world, not the
 * screen: when you spin, it sweeps past exactly like a real wall would.
 */
function drawBackground(view, projection, eye, time, spin) {
  // The inverse of (projection * view) takes a point on the screen back into the world.
  const viewProjection = mat4.multiply(mat4.create(), projection, view);
  const inverseViewProjection = mat4.invert(mat4.create(), viewProjection);

  gl.useProgram(backgroundProgram);
  gl.uniformMatrix4fv(backgroundUniforms.uInverseViewProjection, false, inverseViewProjection);
  gl.uniform3fv(backgroundUniforms.uCameraPosition, eye);
  gl.uniform1f(backgroundUniforms.uTime, time);
  gl.uniform1f(backgroundUniforms.uSpin, spin);

  // It's infinitely far away: don't depth test it and don't write depth, so
  // everything drawn afterwards appears in front of it.
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.bindVertexArray(null);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST);
}

function render(timeMs) {
  // dt = seconds since the last frame. Movement is speed * dt, so it runs at the
  // same real-world speed on a 60 Hz and a 144 Hz screen. Clamp it so a pause
  // (switching tabs) doesn't make you teleport.
  const dt = lastTimeMs === null ? 0 : Math.min(0.1, (timeMs - lastTimeMs) / 1000);
  lastTimeMs = timeMs;
  poleCamera.update(dt);

  resizeCanvasToDisplaySize(gl.canvas);
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(...BACKGROUND_COLOR);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // --- Per-frame values ---
  const camera = useOrbitCamera ? orbitCamera : poleCamera;
  const view = camera.getViewMatrix();
  const aspect = gl.canvas.width / gl.canvas.height;
  const projection = mat4.perspective(mat4.create(), FIELD_OF_VIEW, aspect, 0.05, 100);
  const eye = camera.getPosition();
  const time = (timeMs / 1000) % TIME_WRAP_SECONDS;
  const spin = poleCamera.spinVelocity; // the light show reacts to how fast you spin

  // --- 1. Background: the light show, drawn first, behind everything ---
  drawBackground(view, projection, eye, time, spin);

  // --- 2. Scene objects ---
  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniform1f(uniforms.uTime, time);
  gl.uniform1f(uniforms.uSpin, spin);
  // Arrays of uniforms are sent as one flat list: [x0, y0, z0, x1, y1, z1].
  gl.uniform3fv(uniforms.uLightPositions, [...ROOM_LIGHT.position, ...followSpotPosition(poleCamera.angle)]);
  gl.uniform3fv(uniforms.uLightColors, [...ROOM_LIGHT.color, ...FOLLOW_SPOT.color]);
  gl.uniform1f(uniforms.uAmbient, AMBIENT);
  gl.uniform3fv(uniforms.uCameraPosition, eye);
  gl.uniform3fv(uniforms.uFallbackColor, [1, 0, 1]);

  // --- Per-object values, then draw ---
  for (const obj of objects) {
    if (obj.spinsWithYou) {
      // Rotate the pole about its own axis by the SAME angle the camera has
      // traveled around it. Its surface then stays fixed in front of you, as if
      // the pole turns with your grip, while the world still sweeps past behind.
      //
      // Order matters: model = placement * rotation. Read right to left: first
      // spin the pole around its own center line (object space), THEN move it
      // onto the stage. The other order would swing it around the world origin.
      mat4.rotateY(obj.modelMatrix, obj.placementMatrix, poleCamera.angle);
      mat3.normalFromMat4(obj.normalMatrix, obj.modelMatrix);
    }

    gl.uniformMatrix4fv(uniforms.uModel, false, obj.modelMatrix);
    gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, obj.normalMatrix);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, obj.texture);
    gl.uniform1i(uniforms.uTexture, 0);
    gl.uniform1i(uniforms.uHasTexture, obj.hasUVs ? 1 : 0);

    gl.uniform1f(uniforms.uMetallic, obj.material.metallic);
    gl.uniform1f(uniforms.uSpecular, obj.material.specular);
    gl.uniform1f(uniforms.uShininess, obj.material.shininess);
    gl.uniform1f(uniforms.uReflectivity, obj.material.reflectivity);

    gl.bindVertexArray(obj.vao);
    gl.drawElements(gl.TRIANGLES, obj.indexCount, gl.UNSIGNED_INT, 0);
  }
  gl.bindVertexArray(null);

  // Show only the "return" arrow while away from the pole.
  document.getElementById('pad').classList.toggle('away', poleCamera.mode !== 'holding');

  const degrees = ((poleCamera.angle * 180 / Math.PI) % 360 + 360) % 360;
  setStatus(`${poleCamera.mode} · angle ${degrees.toFixed(0)}° · eye height ${poleCamera.height.toFixed(2)} m · ` +
            `distance ${poleCamera.distance.toFixed(2)} m · spin ${poleCamera.spinVelocity.toFixed(2)} rad/s`);

  requestAnimationFrame(render);
}
