import * as THREE from 'three';

// Hand animation: each hand has a target shape (how curled the fingers are,
// how far they spread, how far the thumb folds) chosen by the animator from
// what the body is doing. Every finger joint is a damped spring chasing its
// target, pushed by the hand's own acceleration and by gravity. So fingers
// trail and flick when the arm swings, droop a little when the palm faces
// down, and bounce on landings, while distal joints move more than the
// knuckles. Visual only.

export const HAND_CONFIG = {
  stiffness: [420, 300, 200], // per segment, knuckle to tip (1/s²)
  damping: 0.5, // damping ratio
  inertiaGain: [1.1, 1.5, 2.0], // how much hand acceleration bends each segment
  gravityGain: [2.5, 3.5, 4.5],
  maxAccel: 220, // m/s², clamps spikes from teleports or frame hitches
  limits: [-0.4, 1.75], // radians: slight hyperextension to a full fist
  // Full-fist angle per segment; a shape's curl scales these.
  fistAngles: [1.45, 1.65, 1.05],
  thumbFist: [0.55, 0.65, 0.8],
  // Curl cascade: the pinky curls a little more than the index when relaxed.
  cascade: [0.88, 0.96, 1.04, 1.12],
  spreadPerFinger: [0.16, 0.04, -0.07, -0.2],
};

// Hand shapes: curl (0 open, 1 fist), spread (0..1), thumb (0 open, 1 folded).
export const HAND_SHAPES = {
  relaxed: { curl: 0.32, spread: 0.08, thumb: 0.25 },
  fist: { curl: 0.72, spread: 0, thumb: 0.8 }, // loose fist
  guard: { curl: 0.98, spread: 0, thumb: 0.95 }, // tight fighting fist
  knife: { curl: 0.1, spread: 0, thumb: 0.45 }, // ninja knife hand: fingers straight and together
  blade: { curl: 0.05, spread: 0.12, thumb: 0.08 }, // ninja run: flat hands trailing
  open: { curl: 0.06, spread: 0.4, thumb: 0.12 }, // reaching, planting, balancing
  grip: { curl: 0.62, spread: 0.05, thumb: 0.55 }, // holding a ledge
  tuck: { curl: 0.78, spread: 0, thumb: 0.85 }, // grabbing the knees in a flip
};

export const emptyShape = () => ({ curl: 0, spread: 0, thumb: 0 });
export function blendShape(out, shape, w) {
  out.curl += shape.curl * w;
  out.spread += shape.spread * w;
  out.thumb += shape.thumb * w;
  return out;
}
export function lerpShape(out, shape, w) {
  out.curl += (shape.curl - out.curl) * w;
  out.spread += (shape.spread - out.spread) * w;
  out.thumb += (shape.thumb - out.thumb) * w;
  return out;
}

const H = HAND_CONFIG;
const GRAVITY = new THREE.Vector3(0, -9.8, 0);
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const normal = new THREE.Vector3();
const across = new THREE.Vector3();

export class HandPhysics {
  // hand: { fingers: [[j0, j1, j2] x4], thumb: [j0, j1, j2] }; side: -1 left, 1 right.
  constructor(hand, side, wrist) {
    this.hand = hand;
    this.side = side;
    this.wrist = wrist;
    this.joints = [...hand.fingers.flat(), ...hand.thumb]; // 12 finger joints, then 3 thumb joints
    this.angle = new Float32Array(15);
    this.vel = new Float32Array(15);
    this.spreadAngle = new Float32Array(4);
    this.target = new Float32Array(15);
    this.prevPos = new THREE.Vector3();
    this.handVel = new THREE.Vector3();
    this.accel = new THREE.Vector3();
    this.ready = false;
    // Small fixed per-finger quirks so the fingers never line up perfectly.
    this.quirk = Array.from({ length: 5 }, (_, i) => Math.sin(i * 12.9898 + side * 78.233) * 0.06);
  }

  reset() {
    this.ready = false;
  }

  // shape: { curl, spread, thumb }. Call after the arm's world matrices are updated.
  update(dt, shape) {
    if (dt <= 0) return;
    this.wrist.getWorldPosition(tmpV);
    if (!this.ready || tmpV.distanceToSquared(this.prevPos) > 1) {
      this.prevPos.copy(tmpV);
      this.handVel.set(0, 0, 0);
      this.accel.set(0, 0, 0);
      this.angle.set(this.targetsFor(shape));
      this.vel.fill(0);
      this.ready = true;
    }
    // Smoothed velocity and acceleration of the hand in world space.
    const v = tmpA.copy(tmpV).sub(this.prevPos).divideScalar(dt);
    this.prevPos.copy(tmpV);
    tmpB.copy(this.handVel);
    this.handVel.lerp(v, 1 - Math.exp(-45 * dt));
    const a = tmpB.subVectors(this.handVel, tmpB).divideScalar(dt);
    this.accel.lerp(a, 1 - Math.exp(-35 * dt));
    if (this.accel.length() > H.maxAccel) this.accel.setLength(H.maxAccel);

    // Palm normal (the direction fingers curl toward) and the across-palm
    // axis in world space.
    this.wrist.getWorldQuaternion(tmpQ);
    normal.set(-this.side, 0, 0).applyQuaternion(tmpQ);
    across.set(0, 0, -1).applyQuaternion(tmpQ);
    const gN = GRAVITY.dot(normal);
    const aN = this.accel.dot(normal);
    const gA = GRAVITY.dot(across);
    const aA = this.accel.dot(across);
    // Inertia pushes the fingers opposite the hand's acceleration.
    const forceN = (k) => gN * H.gravityGain[k] - aN * H.inertiaGain[k];
    const forceThumb = (k) => (gA * H.gravityGain[k] - aA * H.inertiaGain[k]) * -0.6 + forceN(k) * 0.4;

    const target = this.targetsFor(shape);
    const steps = Math.min(6, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < 15; i++) {
        const seg = i % 3;
        const k = H.stiffness[seg];
        const c = 2 * H.damping * Math.sqrt(k);
        const f = i < 12 ? forceN(seg) : forceThumb(seg);
        this.vel[i] += (k * (target[i] - this.angle[i]) - c * this.vel[i] + f) * h;
        this.angle[i] += this.vel[i] * h;
        // Joint limits with a soft bounce.
        if (this.angle[i] < H.limits[0]) {
          this.angle[i] = H.limits[0];
          if (this.vel[i] < 0) this.vel[i] *= -0.2;
        } else if (this.angle[i] > H.limits[1]) {
          this.angle[i] = H.limits[1];
          if (this.vel[i] > 0) this.vel[i] *= -0.2;
        }
      }
    }

    // Spread eases directly (it barely reacts to motion in real hands).
    const ks = 1 - Math.exp(-18 * dt);
    for (let f = 0; f < 4; f++) {
      const t = H.spreadPerFinger[f] * shape.spread + H.spreadPerFinger[f] * 0.15;
      this.spreadAngle[f] += (t - this.spreadAngle[f]) * ks;
    }
    this.apply();
  }

  targetsFor(shape) {
    const t = this.target;
    for (let f = 0; f < 4; f++) {
      const curl = THREE.MathUtils.clamp(shape.curl * H.cascade[f] + this.quirk[f], 0, 1.05);
      for (let k = 0; k < 3; k++) t[f * 3 + k] = 0.06 + H.fistAngles[k] * curl;
    }
    const th = THREE.MathUtils.clamp(shape.thumb + this.quirk[4], 0, 1);
    for (let k = 0; k < 3; k++) t[12 + k] = 0.05 + H.thumbFist[k] * th;
    return t;
  }

  apply() {
    const side = this.side;
    for (let f = 0; f < 4; f++) {
      const [j0, j1, j2] = this.hand.fingers[f];
      j0.rotation.set(this.spreadAngle[f], 0, -side * this.angle[f * 3]);
      j1.rotation.set(0, 0, -side * this.angle[f * 3 + 1]);
      j2.rotation.set(0, 0, -side * this.angle[f * 3 + 2]);
    }
    // The thumb folds back across the palm and in toward it.
    for (let k = 0; k < 3; k++) {
      const a = this.angle[12 + k];
      this.hand.thumb[k].rotation.set(-a * 0.75, 0, -side * a * (k === 0 ? 0.6 : 0.35));
    }
  }
}
