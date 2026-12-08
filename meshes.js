// meshes.js — every shape and texture in the scene, generated in code.
//
// The solid shapes return their data in one common form, ready to upload to
// WebGL (see uploadMesh in main.js):
//
//   { positions, normals, uvs, indices, hasUVs }
//
// All sizes are in METERS, so the scene has real-world proportions.

/**
 * A cylinder standing on the xz plane: its base is at y = 0, its top at y = height.
 *
 * @param {object} options
 * @param {number} options.radius
 * @param {number} options.height
 * @param {number} [options.segments=48]   how many flat strips go around; more = rounder
 * @param {number[]} [options.uvRepeat=[1,1]] how many times the texture repeats around / up the side
 */
export function createCylinder({ radius, height, segments = 48, uvRepeat = [1, 1] }) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // ---------------------------------------------------------------------------
  // The side: a ring of vertices at the bottom and a ring at the top.
  //
  // We go around the circle with angle theta. A point on the circle is
  // (sin θ, cos θ) * radius, and the side's NORMAL at that point is simply
  // (sin θ, 0, cos θ): it points straight out from the center axis.
  //
  // The loop runs segments + 1 times: the last column sits at the same place
  // as the first, but with u = 1 instead of u = 0. That duplicate "seam"
  // column is needed so the texture can wrap all the way around.
  // ---------------------------------------------------------------------------
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;               // 0 → 1 around the cylinder
    const theta = u * Math.PI * 2;
    const x = Math.sin(theta);
    const z = Math.cos(theta);

    for (const y of [0, height]) {        // bottom vertex, then top vertex
      positions.push(x * radius, y, z * radius);
      normals.push(x, 0, z);
      // u goes around, v goes up. Images are stored top row first, so the
      // top of the cylinder gets v = 0 to keep textures right side up.
      uvs.push(u * uvRepeat[0], (1 - y / height) * uvRepeat[1]);
    }
  }

  // Each strip between column i and column i+1 is a rectangle = 2 triangles.
  //   c ---- d      (top)
  //   |  \   |
  //   a ---- b      (bottom)
  // The corners are listed counter-clockwise as seen from outside.
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    const c = a + 1;
    const d = b + 1;
    indices.push(a, b, d, a, d, c);
  }

  // ---------------------------------------------------------------------------
  // The two caps: a "fan" of triangles around a center vertex.
  // Caps get their OWN vertices (not shared with the side) because the cap
  // normal points up/down while the side normal points outward. One corner
  // position, two different normals = two different vertices. This is what
  // makes the edge look sharp instead of smoothly rounded.
  // ---------------------------------------------------------------------------
  for (const [y, ny] of [[height, 1], [0, -1]]) {
    const center = positions.length / 3;
    positions.push(0, y, 0);
    normals.push(0, ny, 0);
    uvs.push(0.5, 0.5);

    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      const x = Math.sin(theta);
      const z = Math.cos(theta);
      positions.push(x * radius, y, z * radius);
      normals.push(0, ny, 0);
      uvs.push(0.5 + 0.5 * x, 0.5 + 0.5 * z); // the cap texture is a circle cut out of the image
    }

    for (let i = 0; i < segments; i++) {
      const first = center + 1 + i;
      // Flip the order on the bottom cap so it is counter-clockwise from below.
      if (ny > 0) indices.push(center, first, first + 1);
      else indices.push(center, first + 1, first);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    hasUVs: true,
  };
}

/**
 * A "lathe" shape (surface of revolution): draw half an outline in 2D, then spin
 * it 360° around the y axis, like a vase on a pottery wheel or wood on a lathe.
 * Perfect for round parts like the pole's floor base and ceiling mount.
 *
 * @param {number[][]} profile  points [radius, y], listed from the bottom center,
 *   outward, then up and back in. Repeat a point twice to make a SHARP edge there;
 *   otherwise the surface is smooth through it.
 * @param {number} [segments=64] steps around the circle
 */
export function createLathe(profile, segments = 64) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // --- 1. A 2D normal for each profile point ---
  // A profile segment going in direction (dr, dy) has the outward 2D normal (dy, -dr):
  // the direction rotated 90° clockwise. (Going outward along the bottom, (1, 0),
  // gives (0, -1): pointing down. Going up the side, (0, 1), gives (1, 0): pointing out.)
  const segmentNormal = (a, b) => {
    const dr = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dr, dy);
    return len === 0 ? null : [dy / len, -dr / len];
  };
  const profileNormals = profile.map((p, i) => {
    const before = i > 0 ? segmentNormal(profile[i - 1], p) : null;
    const after = i < profile.length - 1 ? segmentNormal(p, profile[i + 1]) : null;
    // A repeated point has a zero-length segment on one side (null), so it only
    // takes the normal of the other side: that's what makes the sharp edge.
    if (before && after) {
      const n = [before[0] + after[0], before[1] + after[1]]; // smooth: average both sides
      const len = Math.hypot(n[0], n[1]) || 1;
      return [n[0] / len, n[1] / len];
    }
    return before ?? after ?? [1, 0];
  });

  // v runs along the profile by distance, so a texture isn't stretched.
  const lengths = [0];
  for (let i = 1; i < profile.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  }
  const totalLength = lengths[lengths.length - 1] || 1;

  // --- 2. Spin the profile around the y axis ---
  // A 2D point (r, y) at angle θ becomes the 3D point (r·sinθ, y, r·cosθ), and its
  // 2D normal (nr, ny) becomes (nr·sinθ, ny, nr·cosθ): the same rotation.
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const theta = u * Math.PI * 2;
    const s = Math.sin(theta);
    const c = Math.cos(theta);
    profile.forEach(([r, y], j) => {
      const [nr, ny] = profileNormals[j];
      positions.push(r * s, y, r * c);
      normals.push(nr * s, ny, nr * c);
      uvs.push(u, lengths[j] / totalLength);
    });
  }

  // --- 3. Connect neighboring columns into quads (2 triangles each) ---
  const rows = profile.length;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;       // this column, this point
      const b = (i + 1) * rows + j; // next column, same point
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    hasUVs: true,
  };
}

/**
 * Points along a circular arc, for rounded edges in a lathe profile.
 * Angles in degrees, measured from the +r axis toward +y.
 */
export function arc(centerR, centerY, radius, fromDeg, toDeg, steps = 6) {
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((fromDeg + (toDeg - fromDeg) * (i / steps)) * Math.PI) / 180;
    points.push([centerR + radius * Math.cos(a), centerY + radius * Math.sin(a)]);
  }
  return points;
}

/**
 * Brushed-metal texture for the pole, with a few smudges.
 *
 * Why it matters: a perfectly smooth round pole looks the SAME whether it spins
 * or not, because its reflections belong to the room, not to the pole. Marks ON
 * the surface (grain, fingerprints) rotate with the pole, and that is how your
 * eye can tell it turns with you while the reflections slide over it.
 *
 * Layout: u (x) goes around the pole, v (y) runs along its length. The pole is
 * ~16 cm around and 3 m long, so this image gets stretched a lot vertically:
 * thin vertical lines become long brush strokes, and smudges are drawn squashed
 * so they come out roughly round on the pole.
 */
export function createBrushedMetalImage(baseColor = [212, 215, 220], width = 256, height = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Seeded random numbers, so the pole looks the same every time you reload.
  let seed = 12345;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  const [r, g, b] = baseColor;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, width, height);

  // Brush grain: many thin vertical lines, each slightly lighter or darker.
  for (let x = 0; x < width; x++) {
    const shade = (random() - 0.5) * 18;
    ctx.fillStyle = `rgba(${shade > 0 ? 255 : 0}, ${shade > 0 ? 255 : 0}, ${shade > 0 ? 255 : 0}, ${Math.abs(shade) / 255 * 3})`;
    ctx.fillRect(x, 0, 1, height);
  }

  // Smudges (hand marks), mostly at grabbing height: soft darker patches.
  for (let i = 0; i < 14; i++) {
    const x = random() * width;
    const y = height * (0.25 + random() * 0.6);
    const w = 20 + random() * 40;
    const h = w * 0.22; // squashed: the image is stretched ~4x vertically on the pole
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(60, 55, 50, 0.22)');
    grad.addColorStop(1, 'rgba(60, 55, 50, 0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return canvas;
}

/**
 * The light-show wall: a ring of triangles all around the stage, like a giant
 * projection screen. Each triangle gets the data the course's "custom
 * interpolation" example uses (cube-color-alternatives, example 5):
 *
 *   bary              (1,0,0), (0,1,0) or (0,0,1): which corner of its triangle
 *                     this vertex is. The rasterizer interpolates these, so every
 *                     pixel learns how close it is to each corner.
 *   color0/1/2        the colors of ALL THREE corners, stored on every vertex
 *                     and passed to the fragment shader FLAT (not interpolated),
 *                     so the fragment shader can mix them however it wants.
 *
 * Because each vertex must say which corner it is, triangles cannot share
 * vertices (a shared corner would be corner 0 of one triangle and corner 2 of
 * another). So we store 3 separate vertices per triangle and draw with
 * drawArrays (no index buffer).
 *
 * Layout: rows of triangles in a TRIANGULAR LATTICE. Every other row of points
 * is shifted half a step sideways, so the triangles come out close to
 * equilateral, alternating point-up and point-down.
 *
 *   delay             one random number per triangle: when it lights up as the show fades in
 *   wall              the vertex's spot on the unrolled wall (laps around, height in m)
 *
 * @returns {{positions, barys, colors0, colors1, colors2, delays, walls, vertexCount, circumference}}
 */
export function createTriangleWall({ radius, bottom, rows, columns }) {
  const step = (Math.PI * 2 * radius) / columns; // width of one triangle, in meters
  const rowHeight = step * 0.866;                // height of an equilateral triangle: √3/2 · width

  // Lattice point (row r, column i). Odd rows shift by half a column.
  const angleOf = (r, i) => ((i + 0.5 * (r % 2)) / columns) * Math.PI * 2;
  const pointAt = (r, i) => {
    const a = angleOf(r, i);
    return [Math.sin(a) * radius, bottom + r * rowHeight, Math.cos(a) * radius];
  };
  // Each lattice point gets one color, so neighboring triangles agree at shared
  // corners. Hue goes around the color wheel twice around the room, shifted per row.
  const colorAt = (r, i) => hsvToRgb((angleOf(r, i) / Math.PI + r * 0.13) % 1, 0.85, 1.0);

  // List the triangles as three lattice points each.
  const triangles = [];
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < columns; i++) {
      // L = this row, U = the row above. Column `columns` lands on the same spot
      // as column 0, so the ring closes up by itself.
      const L0 = [r, i], L1 = [r, i + 1], U0 = [r + 1, i], U1 = [r + 1, i + 1];
      if (r % 2 === 0) {
        // Upper row is shifted right: U0 sits between L0 and L1.
        triangles.push([L0, L1, U0], [L1, U1, U0]);
      } else {
        // This row is shifted right: L0 sits between U0 and U1.
        triangles.push([L0, U1, U0], [L0, L1, U1]);
      }
    }
  }

  const positions = [];
  const barys = [];
  const colors0 = [];
  const colors1 = [];
  const colors2 = [];
  const delays = [];
  const walls = [];
  const CORNER_BARY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

  // Seeded random numbers: the same "random" pattern every time you reload.
  let seed = 2026;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  for (const corners of triangles) {
    const cornerColors = corners.map(([r, i]) => colorAt(r, i));
    // DELAY: one random number per TRIANGLE (0..1), stored on all three of its
    // vertices. It decides when this triangle lights up as the show fades in:
    // low delay = early, high delay = late. Random = an irregular pattern.
    const delay = random();
    // WALL COORDINATES: a flat 2D map of the wall, like unrolling the ring into
    // a long poster. x = how far around (0..1 = one full lap), y = height in meters.
    // These are basically UV coordinates for the whole wall. They're computed from
    // the lattice (not from the 3D point), so x keeps growing past 1 across the
    // seam instead of jumping back to 0 in the middle of a triangle.
    const wallOf = ([r, i]) => [angleOf(r, i) / (Math.PI * 2), bottom + r * rowHeight];
    const cornerWalls = corners.map(wallOf);

    corners.forEach(([r, i], k) => {
      positions.push(...pointAt(r, i));
      walls.push(...cornerWalls[k]);
      delays.push(delay);
      barys.push(...CORNER_BARY[k]);   // "I am corner k"
      colors0.push(...cornerColors[0]); // every vertex carries all three corner colors
      colors1.push(...cornerColors[1]);
      colors2.push(...cornerColors[2]);
    });
  }

  return {
    positions: new Float32Array(positions),
    barys: new Float32Array(barys),
    colors0: new Float32Array(colors0),
    colors1: new Float32Array(colors1),
    colors2: new Float32Array(colors2),
    delays: new Float32Array(delays),
    walls: new Float32Array(walls),
    vertexCount: positions.length / 3,
    circumference: Math.PI * 2 * radius, // meters around the wall
  };
}

/** Hue/saturation/value (each 0..1) to [r, g, b] (each 0..1). */
function hsvToRgb(h, s, v) {
  const f = (n) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/**
 * A solid color with fine random speckle, for coated surfaces.
 *   Powder coat: visible "orange peel" speckle (the sprayed-on, baked coating).
 *   Silicone:    very faint speckle (a smooth, soft, rubbery surface).
 * `strength` is how far each speck may lighten or darken the color (0..1).
 */
export function createSpeckleImage(color, strength, width = 128, height = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);

  let seed = 777; // seeded, so it looks the same on every reload
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < width * height * 0.35; i++) {
    const shade = random() < 0.5 ? 0 : 255;          // darker or lighter speck
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${random() * strength})`;
    ctx.fillRect(random() * width, random() * height, 1.5, 1.5);
  }
  return canvas;
}

/** A tiny image filled with one color, for objects that don't need a texture pattern. */
export function createSolidImage(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 4, 4);
  return canvas;
}

/**
 * A checkerboard image drawn on a <canvas>. WebGL accepts a canvas anywhere it
 * accepts an image, so this works with createTexture() from helpers.js.
 *
 * Checkerboard textures make the UV layout easy to SEE.
 * Stretched squares = stretched UVs.
 */
export function createCheckerImage(colorA, colorB, squares = 8, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const step = size / squares;
  for (let row = 0; row < squares; row++) {
    for (let col = 0; col < squares; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? colorA : colorB;
      ctx.fillRect(col * step, row * step, step, step);
    }
  }
  return canvas;
}
