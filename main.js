// main.js — Project 3: "Pole". You stand on a stage holding a pole.
//
// Read top to bottom: SCENE lists what's in the world, main() runs the startup
// steps in order, setUpControls() wires up the arrows, and render() draws one frame.

import {
  loadText, showError, getWebGL2Context, resizeCanvasToDisplaySize,
  createProgram, getUniforms, createAttributeBuffer, createIndexBuffer, createTexture,
  OrbitCamera,
} from './helpers.js';
import {
  createCylinder, createLathe, arc, createCheckerImage, createSolidImage, createBrushedMetalImage,
  createSpeckleImage,
  createTriangleWall,
} from './meshes.js';
import { PoleCamera } from './pole-camera.js';

const { mat3, mat4 } = glMatrix;

// -----------------------------------------------------------------------------
// The scene. Units are meters; the stage floor is centered on the origin and
// the pole runs up the y axis.
//
// Every object is GENERATED in code (see meshes.js):
//   mesh:     () => the shape (positions, normals, UVs, triangles)
//   texture:  () => an image or <canvas> drawn in code
//   material: how its surface reacts to light (see MATERIALS)
//   position / scale: where it stands in the world (its model matrix)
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
//   roughness:    0 = mirror-sharp reflections; higher = blurrier, more matte (optional)
const MATERIALS = {
  wood:   { metallic: 0.0, specular: 0.15, shininess: 16,  reflectivity: 0.6 },
  // Polished metal: a perfect mirror. Small, razor-sharp highlights; all its
  // color comes from what it reflects.
  chrome: { metallic: 1.0, specular: 1.0,  shininess: 300, reflectivity: 1.0 },
  // Powder coat: a glossy colored coating on a metal pole. It sits between
  // chrome and paint: half metallic, so it still mirrors the room (tinted
  // pink) while keeping some solid diffuse color; its reflections are BLURRED
  // (roughness) and its highlight is softer than chrome's, which is what reads
  // as "chrome, but a bit matte".
  powderCoat: { metallic: 0.55, specular: 1.0, shininess: 90, reflectivity: 1.0, roughness: 0.12 },
  // Silicone: soft, grippy rubber. Almost all diffuse; a very low shininess
  // spreads the faint highlight into a wide, dull sheen. Barely reflects.
  silicone: { metallic: 0.0, specular: 0.35, shininess: 6, reflectivity: 0.08 },
};

// The pole finishes you can pick in the panel: a material (how it reacts to
// light) plus a texture (its base color and surface detail).
const POLE_FINISHES = {
  chrome:     { label: 'Chrome',      material: MATERIALS.chrome,     texture: () => createBrushedMetalImage() },
  powderCoat: { label: 'Powder coat', material: MATERIALS.powderCoat, texture: () => createSpeckleImage('#ff3fa4', 0.04) },
  silicone:   { label: 'Silicone',    material: MATERIALS.silicone,   texture: () => createSpeckleImage('#2b2430', 0.08) },
};
const DEFAULT_POLE_FINISH = 'chrome';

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
// The light-show wall: a ring of triangles around the stage (see createTriangleWall).
const LIGHT_WALL = {
  radius: 6.0,          // meters from the pole
  // The wall reaches far BELOW the stage, so wherever you look (even down past
  // the stage edge) you see the show, not a hard line where the wall ends.
  // From 1.9 m eye height, looking down at most 52° (22° head tilt + 30° half
  // the field of view), you'd see 7.7 m below eye level at 6 m away.
  bottom: -7.0,         // meters: well below the stage
  rows: 7,              // rows of triangles stacked up (~1.6 m each): -7 m up to about +4.4 m
  columns: 20,          // triangles around (per row, per orientation): ~1.9 m wide each
  baseRingsPerSecond: 0.8,  // ripple speed when barely spinning (rings flowing inward per second)
  extraRingsPerRadian: 0.6, // added speed per rad/s of spin: full spin (2.5 rad/s) ≈ 2.3 rings/s
  fadeInSeconds: 4.0,       // how long the show takes to fully light up once you spin
  fadeOutSeconds: 6.0,      // how long it takes to go fully dark after you stop
  graffitiFillSeconds: 30.0, // Graffiti: seconds of spinning until the wall is completely covered
};

// The interpolation rules in ripple.frag, in order (the number is the mode).
// Same rules and numbering as the course's cube-color-alternatives examples.
const RULE_NAMES = [
  'Linear',
  'Nearest vertex',
  'Sharpened',
  'Bands',
  'Wireframe',
  'Ripple',
  'Growing territory',
  'Growing wireframe',
  'Graffiti',
];
const DEFAULT_MODE_EVEN = 8; // graffiti
const DEFAULT_MODE_ODD = 8;  // graffiti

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
let wallProgram;        // draws the light-show wall (ripple.vert + ripple.frag)
let wallUniforms;
let wall;               // { vao, vertexCount }
let ripplePhase = 0;    // how far the ripples have traveled; advanced by spinning (see render)
let showLevel = 0;      // 0 = dark, 1 = every triangle lit; follows your spin SLOWLY (see render)
let spinning = false;   // a spin arrow is held while on the pole (see render)
let layoutSeed = 0;     // graffiti arrangement number (fixed: every spin builds on the same wall)
let graffitiSpinTime = 0;    // Graffiti: seconds spent spinning since the wall was last dark
let graffitiLevel = 0;       // Graffiti: 1 while spinning, drains to 0 after you stop (its fade-out)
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

  // Two shader programs: one for the solid scene objects, one for the light-show wall.
  const [vertexSource, fragmentSource, wallVertexSource, wallFragmentSource] = await Promise.all([
    loadText('shaders/basic.vert'),
    loadText('shaders/basic.frag'),
    loadText('shaders/ripple.vert'),
    loadText('shaders/ripple.frag'),
  ]);

  program = createProgram(gl, vertexSource, fragmentSource);
  uniforms = getUniforms(gl, program, [
    'uModel', 'uView', 'uProjection', 'uNormalMatrix',
    'uTexture', 'uHasTexture', 'uFallbackColor', 'uTime',
    'uLightPositions', 'uLightColors', 'uAmbient', 'uCameraPosition',
    'uMetallic', 'uSpecular', 'uShininess', 'uReflectivity', 'uRoughness',
  ]);

  wallProgram = createProgram(gl, wallVertexSource, wallFragmentSource);
  wallUniforms = getUniforms(gl, wallProgram, [
    'uView', 'uProjection', 'uShowLevel', 'uRipplePhase',
    'uModeEven', 'uModeOdd', 'uTime', 'uGlowEdges',
    'uCircumference', 'uSpinTime', 'uGraffitiLevel', 'uFillSeconds', 'uLayoutSeed',
  ]);
  wall = uploadWall(createTriangleWall(LIGHT_WALL));

  poleCamera = new PoleCamera();
  orbitCamera = new OrbitCamera(canvas);
  orbitCamera.target[1] = 1.2; // orbit around the middle of the pole, not the floor

  // Build every scene object (all generated in code, so nothing to download).
  objects = SCENE.map(buildSceneObject);

  // Upload a texture for every pole finish now, so switching is instant.
  for (const finish of Object.values(POLE_FINISHES)) {
    finish.gpuTexture = createTexture(gl, finish.texture());
  }
  setPoleFinish(DEFAULT_POLE_FINISH);

  setUpControls();
  requestAnimationFrame(render);
}

// -----------------------------------------------------------------------------
// Building scene objects
// -----------------------------------------------------------------------------

/** Generate one SCENE entry's mesh and texture and upload them to the GPU. */
function buildSceneObject(entry) {
  const mesh = entry.mesh();
  const image = entry.texture();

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

/**
 * Give the pole a different finish. Only two things change: the MATERIAL
 * numbers sent to basic.frag (how it reacts to light) and the TEXTURE (its
 * base color). The mesh and the lighting code stay exactly the same, which
 * shows how much of a surface's look comes from its material alone.
 */
function setPoleFinish(name) {
  const finish = POLE_FINISHES[name];
  const pole = objects.find((obj) => obj.name === 'pole');
  pole.material = finish.material;
  pole.texture = finish.gpuTexture;
}

function setUpControls() {
  const held = { left: false, right: false, up: false, down: false };

  // Turn "which arrows are held" into the camera's -1 / 0 / +1 inputs.
  const sync = () => {
    poleCamera.input.spin = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    poleCamera.input.climb = (held.up ? 1 : 0) - (held.down ? 1 : 0);    document.querySelectorAll('#pad button').forEach((b) => {
      b.classList.toggle('active', held[b.dataset.dir]);
    });
  };

  const KEY_TO_DIR = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  window.addEventListener('keydown', (e) => {
    // Arrow keys on a focused radio button would switch rules; send them to the camera instead.
    if (KEY_TO_DIR[e.key] && e.target instanceof HTMLInputElement && e.target.type === 'radio') e.target.blur();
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

  // Light-show rule table: one row per rule in RULE_NAMES, with a radio button
  // in the "even" group and one in the "odd" group. Radio buttons with the same
  // `name` form a group: picking one unchecks the others.
  const tableBody = document.querySelector('#mode-table tbody');
  RULE_NAMES.forEach((ruleName, mode) => {
    const row = tableBody.insertRow();
    const nameCell = row.insertCell();
    const number = document.createElement('span');
    number.className = 'num';
    number.textContent = mode;
    nameCell.append(number, ruleName);
    for (const [group, defaultMode] of [['mode-even', DEFAULT_MODE_EVEN], ['mode-odd', DEFAULT_MODE_ODD]]) {
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = group;
      radio.value = mode;
      radio.checked = mode === defaultMode;
      radio.title = `${ruleName} on ${group === 'mode-even' ? 'even' : 'odd'} triangles`;
      // After choosing, give focus back to the page: a focused radio button
      // would otherwise grab the arrow keys and change the rule instead of spinning you.
      radio.addEventListener('change', () => radio.blur());
      row.insertCell().append(radio);
    }
  });

  // Pole finish: one radio button per entry in POLE_FINISHES.
  const finishList = document.getElementById('pole-finish');
  for (const [name, finish] of Object.entries(POLE_FINISHES)) {
    const label = document.createElement('label');
    label.className = 'toggle';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'pole-finish';
    radio.value = name;
    radio.checked = name === DEFAULT_POLE_FINISH;
    radio.addEventListener('change', () => { setPoleFinish(name); radio.blur(); });
    label.append(radio, finish.label);
    finishList.append(label);
  }

  const orbitToggle = document.getElementById('debug-orbit');
  orbitToggle.addEventListener('change', () => { useOrbitCamera = orbitToggle.checked; });
}

/** Same as GLSL's smoothstep: 0 below edge0, 1 above edge1, a smooth S-curve between. */
function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Fill in the "You" readout in the panel. */
function setStatus(camera) {
  const degrees = ((camera.angle * 180 / Math.PI) % 360 + 360) % 360;
  const show = (id, text) => { document.getElementById(id).textContent = text; };
  show('status-mode', camera.mode === 'holding' ? 'holding the pole' : 'walking');
  show('status-angle', `${degrees.toFixed(0)}°`);
  show('status-height', `${camera.height.toFixed(2)} m`);
  show('status-distance', `${camera.distance.toFixed(2)} m`);
  show('status-spin', `${camera.spinVelocity.toFixed(2)} rad/s`);
}

// -----------------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------------

/** Upload the light-show wall. Attribute locations match layout(location = N) in ripple.vert. */
function uploadWall(mesh) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  createAttributeBuffer(gl, 0, mesh.positions, 3); // aPosition
  createAttributeBuffer(gl, 1, mesh.barys, 3);     // aBary
  createAttributeBuffer(gl, 2, mesh.colors0, 3);   // aColor0
  createAttributeBuffer(gl, 3, mesh.colors1, 3);   // aColor1
  createAttributeBuffer(gl, 4, mesh.colors2, 3);   // aColor2
  createAttributeBuffer(gl, 5, mesh.delays, 1);    // aDelay (1 number per vertex)
  createAttributeBuffer(gl, 6, mesh.walls, 2);     // aWall
  gl.bindVertexArray(null);
  return { vao, vertexCount: mesh.vertexCount, circumference: mesh.circumference };
}

/**
 * Draw the light-show wall with ADDITIVE BLENDING.
 *
 * Normally a new pixel REPLACES what was there. With blendFunc(ONE, ONE) the
 * new color is ADDED to what's already on screen: final = new + old. Light works
 * that way (two projectors on one wall add up), and it means a black pixel
 * (show turned off) adds nothing, so the wall becomes completely invisible when
 * you stop spinning. It doesn't hide the dark room behind it.
 *
 * It is drawn BEFORE the stage and pole and does not write depth, so those are
 * always drawn on top of it. Everything on stage is closer than the wall anyway.
 */
function drawRippleWall(view, projection, time) {
  if (showLevel <= 0 && graffitiLevel <= 0) return; // fully dark: nothing to draw

  gl.useProgram(wallProgram);
  gl.uniformMatrix4fv(wallUniforms.uView, false, view);
  gl.uniformMatrix4fv(wallUniforms.uProjection, false, projection);
  gl.uniform1f(wallUniforms.uShowLevel, showLevel);
  gl.uniform1f(wallUniforms.uSpinTime, graffitiSpinTime);
  gl.uniform1f(wallUniforms.uGraffitiLevel, graffitiLevel);
  gl.uniform1f(wallUniforms.uFillSeconds, LIGHT_WALL.graffitiFillSeconds);
  gl.uniform1f(wallUniforms.uLayoutSeed, layoutSeed);
  gl.uniform1f(wallUniforms.uTime, time);
  // The radio buttons pick the rule for even and odd triangles (see RULE_NAMES).
  gl.uniform1i(wallUniforms.uModeEven, Number(document.querySelector('input[name="mode-even"]:checked').value));
  gl.uniform1i(wallUniforms.uModeOdd, Number(document.querySelector('input[name="mode-odd"]:checked').value));
  gl.uniform1i(wallUniforms.uGlowEdges, document.getElementById('glow-edges').checked ? 1 : 0);

  // Graffiti rule: it works in meters on the unrolled wall, so it needs the wall's length.
  gl.uniform1f(wallUniforms.uCircumference, wall.circumference);
  gl.uniform1f(wallUniforms.uRipplePhase, ripplePhase);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.depthMask(false);

  gl.bindVertexArray(wall.vao);
  gl.drawArrays(gl.TRIANGLES, 0, wall.vertexCount); // no index buffer: 3 vertices per triangle

  gl.depthMask(true);
  gl.disable(gl.BLEND);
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

  // The ripples always flow inward at a base speed, and faster the harder you spin.
  // We ADD to the phase each frame instead of computing phase = time * speed:
  // if speed changed, time * speed would jump, and the ripples would jerk.
  // Adding a little each frame keeps them flowing smoothly as speed changes.
  const ringsPerSecond = LIGHT_WALL.baseRingsPerSecond + Math.abs(spin) * LIGHT_WALL.extraRingsPerRadian;
  ripplePhase = (ripplePhase + ringsPerSecond * dt) % 1000; // wrap so it never loses float precision

  // SPINNING = a spin arrow is held while you're on the pole. (Not "spin speed > 0":
  // after you let go, the speed takes about a second to glide to zero, and the
  // show must not keep growing during that glide.)
  spinning = poleCamera.mode === 'holding' && poleCamera.input.spin !== 0;

  // Spinning again never restarts the show: the graffiti arrangement and its spin
  // clock carry over from every earlier spin, so whatever you've built up comes
  // back and keeps growing. The fade starts the moment you let go of spin, while
  // the pole is still gliding to a stop.

  // Graffiti timing: the spin clock only runs while you spin, so stickers keep
  // arriving for as long as you keep going. graffitiLevel is the fade-out: it comes
  // back up within half a second when you spin, and drains as soon as you stop.
  if (spinning) {
    graffitiSpinTime += dt;
    graffitiLevel = Math.min(1, graffitiLevel + dt / 0.5);
  } else {
    graffitiLevel = Math.max(0, graffitiLevel - dt / LIGHT_WALL.fadeOutSeconds);
  }

  // SHOW LEVEL: how far the show has faded in, 0..1.
  // While spinning it rises toward where your speed says it should be (1 near
  // full speed) and NEVER falls, so nothing fades while you spin. Once you stop,
  // it drains to 0. It moves at a fixed, slow rate: fadeInSeconds to fill up,
  // fadeOutSeconds to drain. Each triangle (and each graffiti sticker) lights up when
  // showLevel passes its own random threshold, so stopping can only turn things
  // off, never on.
  if (spinning) {
    const target = smoothstep(0.15, 1.5, Math.abs(spin));
    showLevel = Math.max(showLevel, Math.min(target, showLevel + dt / LIGHT_WALL.fadeInSeconds));
  } else {
    showLevel = Math.max(0, showLevel - dt / LIGHT_WALL.fadeOutSeconds);
  }

  // --- 1. The light-show wall, behind everything ---
  drawRippleWall(view, projection, time);

  // --- 2. Scene objects ---
  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniform1f(uniforms.uTime, time);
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
    gl.uniform1f(uniforms.uRoughness, obj.material.roughness ?? 0);

    gl.bindVertexArray(obj.vao);
    gl.drawElements(gl.TRIANGLES, obj.indexCount, gl.UNSIGNED_INT, 0);
  }
  gl.bindVertexArray(null);

  // Away from the pole: hide the spin arrows, relabel ▲ / ▼ as walking.
  document.getElementById('pad').classList.toggle('away', poleCamera.mode !== 'holding');

  setStatus(poleCamera);

  requestAnimationFrame(render);
}
