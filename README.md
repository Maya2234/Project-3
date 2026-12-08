# Project 3: Pole — a first-person light show

> **TODO (before submitting):** add your name, the course number and the date here.

You are a performer on a small round stage, holding a chrome pole. Spin, and a wall
of light fades in all around you; climb, step away, come back. Stop spinning, and
the show slowly fades back to darkness.

Built with **JavaScript + WebGL2 only** (no three.js or other graphics frameworks).
The only library is [gl-matrix](https://glmatrix.net/) for vector and matrix math.

**Contents:** [1. Design](#1-design) · [2. Implementation](#2-implementation) ·
[3. Computer graphics principles](#3-computer-graphics-principles) ·
[4. Screenshots and video](#4-screenshots-and-video) · [5. Presentation](#5-presentation) ·
[Running it](#running-it) · [Credits](#credits)

---

## 1. Design

### Original sketches

| First concept | The light wall |
|---|---|
| ![First sketch: the pole rising from a round stage, seen from the performer's point of view, with the four controls drawn beside it](docs/images/sketch-1-concept.jpeg) | ![Second sketch: the same view with a diagonal lattice of lines behind the pole, the wall of light](docs/images/sketch-2-light-wall.jpeg) |

### Concept

- **You are the character.** The camera is the performer's eyes. The pole always
  stays straight ahead of you, the way it would if you were holding it.
- **Spinning is the show.** When you spin, you see the room sweep past behind the
  pole, and a wall of light wakes up around you. The faster and longer you spin, the
  more of it lights up. When you stop, it fades away.
- **Four controls**, arranged as a diamond to the right of the pole (as in the
  sketch): **▲ climb**, **◀ spin left**, **▶ spin right**, **▼ leave**.
- **The light wall** (second sketch): a lattice of triangles all around the stage.
  Each triangle is a little screen that can show a different light rule.

### How the design changed while building it

| In the sketch | What I built, and why |
|---|---|
| Pole and stage | Kept. Chrome pole with a 3D floor base and ceiling mount; wooden stage. |
| Spin left / right | Kept. The camera orbits the pole; the pole turns with you (see [3.1](#31-transformations-and-the-spin-illusion)). |
| Climb / leave | Kept. Leaving became walking: hold ▼ on the floor to let go and walk away, hold ▲ to walk back. |
| Lattice of light behind the pole | Built as a ring of triangles 6 m away that fades in while you spin. |
| Light changes to music | **Not yet.** Planned next (Web Audio frequency data driving the show). |
| Dizziness | **Not yet.** Planned (screen effects that grow with how long you spin). |

---

## 2. Implementation

### Files

| File | What it does |
|------|--------------|
| [main.js](main.js) | The scene list, startup, controls, and the render loop that draws every frame |
| [pole-camera.js](pole-camera.js) | The first-person camera: spinning, climbing, walking |
| [meshes.js](meshes.js) | Shapes generated in code (cylinder, lathe, triangle wall) and textures drawn in code |
| [shaders/basic.vert](shaders/basic.vert), [shaders/basic.frag](shaders/basic.frag) | Stage and pole: lighting, materials, reflections |
| [shaders/ripple.vert](shaders/ripple.vert), [shaders/ripple.frag](shaders/ripple.frag) | The light wall: 9 light rules |
| [index.html](index.html) | Page layout, arrow pad, light-show controls |
| [helpers.js](helpers.js), [obj-loader.js](obj-loader.js) | From the course starter: shader/buffer/texture helpers, debug orbit camera, OBJ loader |
| `models/` | For models exported from Blender (`.obj` + `.png`) |

### Walkthrough

**The scene** ([main.js](main.js), `SCENE`). Everything is in meters:
- a stage: a cylinder 3 m across and 25 cm tall, with a checkerboard texture;
- a chrome pole: 5 cm thick and 3 m tall, standing on the stage;
- a floor base and a ceiling mount, the same shape, the second one mirrored upside down.

**Each frame** ([main.js](main.js), `render()`):
1. Advance the camera by the time since the last frame (`dt`).
2. Update the light show: the ripple phase and the *show level* (how far the show has faded in).
3. Draw the light wall first, behind everything.
4. Draw the stage, pole, base and mount with the lighting shader.

**Controls** ([pole-camera.js](pole-camera.js)):
- ◀ / ▶: spin. The speed eases up and down, so spinning has momentum.
- ▲ / ▼: climb up and down the pole. On the floor, holding ▼ lets go of the pole
  and walks you away; holding ▲ walks you back, and you grab the pole again.
- While you are away from the pole, the spin arrows are hidden.

**The light wall** ([meshes.js](meshes.js) `createTriangleWall`, [shaders/ripple.frag](shaders/ripple.frag)):
- A ring of 280 triangles, 6 m from the pole, from well below the stage to 4.4 m up.
- Radio buttons choose one **light rule for even triangles** and one for **odd
  triangles**, so the two rules form a checkerboard:

| # | Rule | Looks like |
|---|------|-----------|
| 0 | Linear | smooth color blend across each triangle |
| 1 | Nearest vertex | three flat color patches per triangle |
| 2 | Sharpened | pure corner colors, blending squeezed to the middle |
| 3 | Bands | contour-map stripes |
| 4 | Wireframe | dark triangle edges |
| 5 | Ripple | nested triangles flowing inward, faster when you spin |
| 6 | Growing territory | one corner's color grows across the triangle, then the next |
| 7 | Growing wireframe | dark edges grow inward until they meet, then shrink back |
| 8 | Y2K | hot pink and yellow stars and chunky asterisks popping up, overlapping and fading |

- **Glowing edges** adds white outlines to rules 0–7.
- **Fading:** while you spin, the show level rises over about 4 seconds; after you
  stop, it drains over about 6 seconds. Each triangle has its own random turn-on
  point, so the wall lights up (and goes dark) in an irregular pattern.

---

## 3. Computer graphics principles

Each section names the principle, how it shows up on screen, and where it is in the code.

### 3.1 Transformations and the spin illusion

- **Model, view and projection matrices.** Every vertex goes through
  `projection × view × model × position` ([shaders/basic.vert](shaders/basic.vert)):
  - *model*: places an object in the world (moves the pole onto the stage);
  - *view*: places the world in front of the camera;
  - *projection*: perspective, so things farther away look smaller (60° field of view).
- **The spin is a camera move, not a world move.** The camera sits on a circle
  around the pole, `(sin θ · d, height, cos θ · d)`, and always looks at the pole
  with `lookAt` ([pole-camera.js](pole-camera.js)). The pole stays centered while the
  room sweeps past. Moving the camera one way looks the same as turning the world
  the other way: relative motion.
- **The pole turns with you.** Its model matrix is `placement × rotateY(θ)`, using the
  same angle as the camera ([main.js](main.js), `render()`). Read right to left: spin
  the pole around its own center line, *then* move it onto the stage. In the other
  order it would swing around the middle of the room.
- **Mirroring with a negative scale.** The ceiling mount is the floor base with scale
  `(1, −1, 1)`, which flips it upside down.
- **Normal matrix.** Normals are transformed by the inverse transpose of the model
  matrix, so they stay perpendicular to the surface.

### 3.2 Geometry generated in code

- **Cylinder** ([meshes.js](meshes.js), `createCylinder`): rings of vertices at the
  bottom and top; each side normal is `(sin θ, 0, cos θ)`, pointing straight out from
  the axis. The caps get their *own* vertices with up/down normals, which keeps the
  edge sharp.
- **Lathe / surface of revolution** (`createLathe`): a 2D outline spun 360°. Used for
  the base: a disc with a rounded rim and a dome that narrows onto the pole. A profile
  segment going in direction `(dr, dy)` has the outward normal `(dy, −dr)`.
- **Triangle lattice** (`createTriangleWall`): rows of points, every other row shifted
  half a step, so the triangles come out close to equilateral. Each triangle has its
  own three vertices (no sharing), because every vertex must say *which corner it is*.

### 3.3 Lighting models

All in [shaders/basic.frag](shaders/basic.frag):
- **Ambient:** a little light everywhere, so nothing is pitch black.
- **Lambert diffuse:** `max(dot(N, L), 0)`, the cosine of the angle between the surface
  normal and the direction to the light. Light that hits at an angle is spread over
  more area, so it is dimmer.
- **Blinn-Phong specular:** `pow(max(dot(N, H), 0), shininess)` with `H` halfway between
  the light and the eye. The chrome uses shininess 300 (a small, sharp highlight); the
  wood uses 16.
- **Two point lights, and light adds up:** the shader loops over both lights.
  - A warm **room light**, fixed in the world. Its highlight slides across the pole as
    you spin: proof that you are moving.
  - A cool **follow spot** that orbits with you, like a spotlight operator following a
    performer. Its highlight stays put on the pole.

### 3.4 Materials and reflections

- **Metal vs. non-metal:** metals have no diffuse color, and their highlights and
  reflections take on the metal's color. Wood has colored diffuse light and white
  highlights.
- **Fresnel (Schlick's approximation):** every surface reflects more at glancing angles,
  like a lake seen from the shore. That is why the far edge of the stage looks
  shinier than the floor right under you.
- **Environment reflection:** `reflect(−V, N)` bounces the eye ray off the surface, and
  `environment(R)` paints what a studio would look like in that direction (soft
  boxes, walls, floor). The chrome gets its broad bright and dark bands from this.

### 3.5 Color: linear light, HDR, tone mapping and gamma

- Image colors are stored in sRGB; lighting math is only correct on **linear** values,
  so texture colors are converted with `pow(c, 2.2)` first.
- Lights may be brighter than 1.0 (**HDR**). The **ACES tone mapping curve** rolls
  bright values off gently instead of clipping them to flat white.
- **Gamma correction** `pow(c, 1/2.2)` converts back for the monitor.

### 3.6 Textures

- **UV coordinates** map each vertex to a spot on an image; textures repeat to tile the
  stage. Checkerboards make the UV layout easy to see.
- **Textures drawn in code** ([meshes.js](meshes.js)): the checkerboards and the pole's
  **brushed-metal grain with fingerprint smudges** are drawn on a `<canvas>` and
  uploaded as WebGL textures.
- **Why the smudges matter:** a perfectly smooth round pole looks identical whether it
  spins or not, because its reflections belong to the room. Marks *on* the pole stay in
  front of you while the reflections slide across them.
- **Mipmaps** (from the starter's `createTexture`): smaller pre-blurred copies of each
  texture, so distant textures don't shimmer.

### 3.7 Interpolation, barycentric coordinates and per-triangle rules

Based on the course's custom-interpolation and per-triangle-rules examples.
- Each vertex carries its **barycentric coordinates**, `(1,0,0)`, `(0,1,0)` or
  `(0,0,1)`, and the colors of all three corners of its triangle.
- The rasterizer **interpolates** the barycentric coordinates, so every pixel learns
  how close it is to each corner. The corner colors are sent **`flat`** (not
  interpolated), so the fragment shader gets the raw ingredients and can mix them with
  its own rule.
- `min(b.x, b.y, b.z)` is the **distance to the nearest edge**: 0 on every edge, 1/3 at
  the center. Rules 4, 5 and 7 and the glowing edges are built on it.
- **Even and odd triangles:** the vertex shader computes the triangle number from the
  built-in `gl_VertexID` (`gl_VertexID / 3`), and the fragment shader picks a rule with
  `triangle % 2`.

### 3.8 Procedural shapes: signed distance functions

The Y2K stars and asterisks are drawn with math, not images
([shaders/ripple.frag](shaders/ripple.frag), `y2k()`):
- A **signed distance function** says how far a point is from a shape's edge: negative
  inside, positive outside. A 5-point star, and an asterisk built from three rounded
  bars (union = `min` of distances).
- `fwidth()` gives a soft one-pixel edge, so shapes are smooth at any distance.
- **Randomness without `random()`:** a hash turns a cell number and a cycle number
  into a repeatable random value. Each sticker re-rolls its shape, color, size, spot
  and tilt every cycle.
- **Painter's algorithm:** three layers of stickers are painted back to front, so they
  overlap.

### 3.9 Blending, depth and draw order

- The light wall uses **additive blending** (`blendFunc(ONE, ONE)`): its color is added
  to what is on screen, like projected light. Black adds nothing, so a dark wall is
  invisible.
- It is drawn first and does not write depth, so the stage and pole always appear in
  front of it.

### 3.10 Animation over time

- Movement uses **`dt`** (seconds since the last frame), so it runs at the same speed
  on any screen refresh rate.
- **Easing:** speeds move a fraction of the way toward their target each frame, which
  gives spinning and walking momentum.
- **Phase accumulation:** the ripple position is advanced a little every frame instead
  of computing `time × speed`. If the speed changes, `time × speed` would jump; adding
  keeps the ripples flowing smoothly.

---

## 4. Screenshots and video

> **TODO:** capture these and save them in `docs/images/`, then replace each line with
> `![description](docs/images/file-name.png)`.

- [ ] The starting view: the pole straight ahead, the stage below
- [ ] Mid-spin, with the light wall fading in triangle by triangle
- [ ] Ripple (rule 5) on both even and odd triangles
- [ ] Two different rules side by side (for example Ripple + Growing wireframe)
- [ ] Y2K mode (rule 8)
- [ ] Close-up of the chrome pole: highlights, reflections, smudges
- [ ] The floor base (walk away from the pole to see it)
- [ ] "Debug: outside view" showing the whole scene from outside

**Video:** TODO: record a 1–2 minute walkthrough (for example with the Windows Game
Bar, Win + Alt + R) and link it here.

---

## 5. Presentation

> **TODO:** turn this into your in-class talk.

1. **The idea** (show the sketches): you are the performer; spinning drives the show.
2. **Live demo:** spin, watch the wall fade in; climb; walk away and back; switch rules.
3. **One principle up close:** the spin illusion (camera orbit + pole rotation), with
   the outside debug view.
4. **The light wall:** barycentric coordinates, flat varyings, even/odd rules.
5. **What's next:** music and dizziness.

---

## Running it

Browsers block pages opened as `file://` from loading other files, so you need a local
web server. From this folder, run **one** of these:

```sh
npx http-server -c-1 -p 8000     # needs Node; -c-1 turns off caching. Then open http://localhost:8000
npm start                        # same as the npx line
python -m http.server 8000       # no caching control: hard-reload after edits
```

VS Code's Live Server extension also works (right-click `index.html` → Open with Live
Server). After editing a shader, reload the page; if nothing changes, hard reload
(Ctrl+Shift+R).

### Controls

| Input | Action |
|-------|--------|
| ← / → (hold) | Spin around the pole |
| ↑ (hold) | Climb; when away from the pole, walk back to it |
| ↓ (hold) | Climb down; on the floor, keep holding to let go and walk away |
| R | Reset |
| Light show radio buttons | The rule for even and odd triangles of the wall |
| Glowing edges | White triangle outlines (rules 0–7) |
| Debug: outside view | See the scene from outside (drag to orbit, wheel to zoom) |

### Troubleshooting

- **A red error box appears:** read it first; it usually names the file or shader line
  at fault. More detail is in the browser console (F12).
- **"Could not fetch …":** the page was opened as `file://`. Use a local server.

---

## Credits

- **Course Project 3 starter:** `helpers.js`, `obj-loader.js` and the original page structure.
- **Interpolation rules 0–7:** the course's cube-color-alternatives examples
  ("Do-it-yourself interpolation" and "Per-triangle rules").
- **5-point star distance function:** Inigo Quilez ([iquilezles.org](https://iquilezles.org)), MIT license.
- **gl-matrix:** Brandon Jones and Colin MacKenzie IV, MIT license (see the header of `lib/gl-matrix-min.js`).
- **Sketches:** my own (`docs/images/`).

> **TODO:** if your course asks you to disclose tools you used (including AI assistants),
> add that here.
