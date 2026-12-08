// pole-camera.js — the first-person camera: YOU, holding the pole.
//
// THE SPIN ILLUSION
// The pole never leaves the center of the screen, yet you feel yourself spin.
// We do that by moving the CAMERA (the view matrix), not the pole:
//
//   * The camera sits on a circle around the pole's axis (the y axis),
//     at angle `angle` and distance `distance`.
//   * It always looks AT the pole.
//
// So as `angle` changes, the pole stays dead center while the stage, lights and
// background sweep past behind it — exactly what you'd see spinning on a pole.
// Nothing in the world moves; only our point of view does. (Relative motion:
// rotating the camera one way looks identical to rotating the world the other way.)
//
// Controls (keyboard arrows or the on-screen pad):
//   ←  / →   spin left / right (hold)
//   ↑        climb (hold)
//   ↓        climb down (hold); on the floor, it LEAVES: you let go and walk away
//            on your own. While away, ↑ is the only control: it walks you back.
//
// `mode` tracks which of these three situations you are in:
//   'holding'   on the pole: spin and climb
//   'leaving'   walking away from the pole (automatic)
//   'returning' walking back to the pole (automatic, after pressing ↑)

const { mat4, vec3 } = glMatrix;

// All distances in meters.
export const POLE_CAMERA_DEFAULTS = {
  floorEyeHeight: 1.9,   // eye height standing on the stage (0.25 m stage + 1.65 m person)
  maxEyeHeight: 2.9,     // stop climbing a little below the top of the pole
  holdDistance: 0.45,    // how far your eyes are from the pole's center while holding it
  leaveDistance: 4.0,    // how far you can walk away
  maxSpinSpeed: 2.5,     // radians per second at full spin
  climbSpeed: 0.6,       // meters per second
  walkSpeed: 1.2,        // meters per second, walking away from / back to the pole
  responsiveness: 3.0,   // how quickly speed catches up to the input (higher = snappier)
  lookDownAngle: (22 * Math.PI) / 180, // head tilted down a bit so you can see the stage
};

export class PoleCamera {
  constructor(settings = {}) {
    this.s = { ...POLE_CAMERA_DEFAULTS, ...settings };
    this.input = { spin: 0, climb: 0 }; // each is -1, 0 or +1, set by the controls
    this.reset();
  }

  reset() {
    this.angle = 0;                    // radians around the pole
    this.height = this.s.floorEyeHeight;
    this.distance = this.s.holdDistance;
    this.spinVelocity = 0;             // radians per second (signed). Later: drives the light show.
    this.climbVelocity = 0;            // meters per second (signed)
    this.walkVelocity = 0;             // meters per second, + = away from the pole
    this.mode = 'holding';
  }

  /**
   * Turn around and walk back to the pole. Called the moment ↑ is pressed, so
   * even a quick tap counts (update() only sees keys that are still held at
   * the next frame).
   */
  requestReturn() {
    if (this.mode === 'leaving') this.mode = 'returning';
  }

  /** Advance the camera by dt seconds. Call once per frame. */
  update(dt) {
    const s = this.s;
    const holding = this.mode === 'holding';

    // Ease velocity toward the target instead of jumping, so starting and
    // stopping feels like momentum. Each frame we close a fraction
    // (responsiveness * dt) of the gap between the current and target speed.
    const ease = Math.min(1, s.responsiveness * dt);
    const easeToward = (current, target) => current + (target - current) * ease;

    // Spinning: only while holding the pole. Letting go glides the spin to a stop.
    this.spinVelocity = easeToward(this.spinVelocity, holding ? this.input.spin * s.maxSpinSpeed : 0);
    this.angle += this.spinVelocity * dt;

    if (holding) {
      // Climbing up and down the pole.
      this.climbVelocity = easeToward(this.climbVelocity, this.input.climb * s.climbSpeed);
      this.height = Math.min(s.maxEyeHeight, Math.max(s.floorEyeHeight, this.height + this.climbVelocity * dt));

      // Pressing ↓ while standing on the floor means "leave".
      const onFloor = this.height <= s.floorEyeHeight + 0.001;
      if (onFloor && this.input.climb < 0) {
        this.mode = 'leaving';
        this.climbVelocity = 0;
      }
    } else {
      // Away from the pole: ↑ is the only control, and it turns you around.
      if (this.mode === 'leaving' && this.input.climb > 0) this.mode = 'returning';

      const direction = this.mode === 'leaving' ? 1 : -1;
      this.walkVelocity = easeToward(this.walkVelocity, direction * s.walkSpeed);
      this.distance += this.walkVelocity * dt;

      if (this.distance >= s.leaveDistance) {
        this.distance = s.leaveDistance;   // walked as far as you go: stand and watch
      }
      if (this.mode === 'returning' && this.distance <= s.holdDistance) {
        this.distance = s.holdDistance;    // back at the pole: grab it again
        this.walkVelocity = 0;
        this.mode = 'holding';
      }
    }
  }

  /** Eye position in world space (also needed later for specular highlights). */
  getPosition(out = vec3.create()) {
    return vec3.set(out,
      Math.sin(this.angle) * this.distance,
      this.height,
      Math.cos(this.angle) * this.distance);
  }

  getViewMatrix(out = mat4.create()) {
    // Look at a point ON the pole's axis, so the pole stays centered left-to-right.
    // We aim slightly below eye level (tilting the head down by `lookDownAngle`)
    // so the stage floor is in view: tan(angle) = drop / distance.
    const drop = Math.tan(this.s.lookDownAngle) * this.distance;
    const target = [0, this.height - drop, 0];
    return mat4.lookAt(out, this.getPosition(), target, [0, 1, 0]);
  }
}
