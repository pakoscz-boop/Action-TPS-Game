import * as THREE from 'three';

// Pose library for the procedural animator (character.js).
//
// A pose is a rotation [x, y, z] per joint plus a hips height offset. Joint
// conventions (see animeModel.js): positive X swings a limb forward, knees
// bend with negative X, elbows with positive X, ankles point the toes up with
// positive X, a negative spine X leans forward, positive neck/head X looks
// up, positive Y turns left. Left limbs move outward with negative Z, right
// limbs with positive Z.

export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'armL.shoulder', 'armL.elbow', 'armL.wrist', 'armR.shoulder', 'armR.elbow', 'armR.wrist',
  'legL.hip', 'legL.knee', 'legL.ankle', 'legR.hip', 'legR.knee', 'legR.ankle',
];

export const emptyPose = () => {
  const p = { height: 0 };
  for (const j of JOINTS) p[j] = [0, 0, 0];
  return p;
};

export function blendInto(out, pose, w) {
  if (w <= 0) return;
  out.height += pose.height * w;
  for (const j of JOINTS) for (let i = 0; i < 3; i++) out[j][i] += pose[j][i] * w;
}

// Sprint cycle in the anime "ninja run" style: torso pitched far forward, head
// up looking ahead, arms swept straight back behind the body, long reaching
// strides with high knees. phase advances 2π per two steps; sprint is 0..1.
export function sprintPose(phase, sprint) {
  const p = emptyPose();
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const s2 = Math.sin(phase * 2);
  const amp = 0.85 + 0.25 * sprint;

  // Legs: big forward reach (the torso lean shifts the swing forward),
  // knee folds high during the forward swing, toes push off behind.
  const legBias = 0.3 + 0.1 * sprint;
  p['legL.hip'][0] = legBias + s * amp;
  p['legR.hip'][0] = legBias - s * amp;
  p['legL.knee'][0] = -(0.3 + (1.5 + 0.4 * sprint) * Math.max(0, c));
  p['legR.knee'][0] = -(0.3 + (1.5 + 0.4 * sprint) * Math.max(0, -c));
  p['legL.ankle'][0] = -0.45 * Math.max(0, -s) + 0.2 * Math.max(0, c);
  p['legR.ankle'][0] = -0.45 * Math.max(0, s) + 0.2 * Math.max(0, -c);

  // Arms: locked straight back and a little out, trailing behind the body,
  // with a small flutter from the footfalls.
  const back = -(0.82 + 0.1 * sprint) + 0.05 * s2;
  // The flutter trails the footfalls, hands trail the arms, and the two arms
  // are not quite mirror images.
  const sa = Math.sin(phase - 0.5);
  const sh = Math.sin(2 * phase - 1.2);
  p['armL.shoulder'] = [back + 0.05 * sa, 0.25 + 0.04 * sa, -0.22 - 0.03 * sh];
  p['armR.shoulder'] = [back + 0.03 - 0.05 * sa, -0.22 + 0.04 * sa, 0.2 + 0.03 * sh];
  p['armL.elbow'][0] = 0.1 + 0.06 * Math.max(0, sh);
  p['armR.elbow'][0] = 0.14 + 0.06 * Math.max(0, -sh);
  p['armL.wrist'] = [-0.35 + 0.1 * sh, 0.05 * sa, 0]; // palms flick up behind
  p['armR.wrist'] = [-0.32 - 0.1 * sh, 0.05 * sa, 0];

  // Torso pitched hard forward from the hips, head raised to look ahead.
  p.hips[0] = -0.12 - 0.06 * sprint;
  p.spine[0] = -(0.62 + 0.14 * sprint);
  p.chest[0] = -0.05;
  p.hips[1] = -s * 0.14; // hips rotate with the stride, shoulders stay square
  p.hips[2] = c * 0.04;
  p.chest[1] = s * 0.08;
  p.neck[0] = 0.5 + 0.14 * sprint - 0.04 * Math.cos(2 * phase - 0.5); // head steadies against the bounce
  p.head[0] = 0.18;
  // Low, driving stance; highest mid-flight between steps.
  p.height = -0.09 + 0.05 * Math.abs(s);
  return p;
}

// Airborne poses. Moving jumps use a ninja leap (torso forward, arms swept
// back, lead knee up, trail leg stretched behind); standing jumps tuck both
// knees. Both open into a balanced falling pose that reaches for the ground.
export function riseNinja() {
  const p = emptyPose();
  p.hips[0] = -0.1;
  p.spine[0] = -0.55;
  p.neck[0] = 0.5;
  p.head[0] = 0.15;
  p['armL.shoulder'] = [-1.0, 0.25, -0.3];
  p['armR.shoulder'] = [-1.0, -0.25, 0.3];
  p['armL.elbow'][0] = 0.1;
  p['armR.elbow'][0] = 0.1;
  p['armL.wrist'][0] = -0.35;
  p['armR.wrist'][0] = -0.35;
  p['legL.hip'][0] = 1.45;
  p['legL.knee'][0] = -1.9;
  p['legL.ankle'][0] = -0.2;
  p['legR.hip'][0] = -0.55;
  p['legR.knee'][0] = -0.5;
  p['legR.ankle'][0] = -0.5;
  return p;
}

export function riseStanding() {
  const p = emptyPose();
  p.spine[0] = -0.15;
  p.neck[0] = 0.15;
  p['armL.shoulder'] = [0.4, 0, -0.6];
  p['armR.shoulder'] = [0.4, 0, 0.6];
  p['armL.elbow'][0] = 1.0;
  p['armR.elbow'][0] = 1.0;
  p['legL.hip'][0] = 1.2;
  p['legL.knee'][0] = -1.9;
  p['legR.hip'][0] = 1.0;
  p['legR.knee'][0] = -1.7;
  p['legL.ankle'][0] = -0.3;
  p['legR.ankle'][0] = -0.3;
  return p;
}

// Tight ball for flips.
export function tuckPose() {
  const p = emptyPose();
  p.spine[0] = -0.5;
  p.chest[0] = -0.2;
  p.neck[0] = 0.4;
  p['armL.shoulder'] = [0.9, 0, -0.2];
  p['armR.shoulder'] = [0.9, 0, 0.2];
  p['armL.elbow'][0] = 1.4;
  p['armR.elbow'][0] = 1.4;
  p['legL.hip'][0] = 1.55;
  p['legR.hip'][0] = 1.5;
  p['legL.knee'][0] = -2.2;
  p['legR.knee'][0] = -2.2;
  p['legL.ankle'][0] = -0.4;
  p['legR.ankle'][0] = -0.4;
  return p;
}

export function fallPose() {
  const p = emptyPose();
  p.spine[0] = -0.25;
  p.neck[0] = 0.3;
  p['armL.shoulder'] = [-0.5, 0, -1.0];
  p['armR.shoulder'] = [-0.5, 0, 1.0];
  p['armL.elbow'][0] = 0.3;
  p['armR.elbow'][0] = 0.3;
  p['legL.hip'][0] = 0.45;
  p['legL.knee'][0] = -0.7;
  p['legR.hip'][0] = 0.15;
  p['legR.knee'][0] = -0.5;
  p['legL.ankle'][0] = -0.2;
  p['legR.ankle'][0] = -0.2;
  return p;
}

// vy: vertical speed, lunge: 0 (standing jump) .. 1 (running jump).
export function airPose(vy, lunge) {
  const out = emptyPose();
  const t = THREE.MathUtils.clamp((vy + 2) / 7, 0, 1); // 1 = rising
  blendInto(out, riseNinja(), t * lunge);
  blendInto(out, riseStanding(), t * (1 - lunge));
  blendInto(out, fallPose(), 1 - t);
  return out;
}

// Running up a wall hand over hand: arms reach overhead in turn, knees
// drive up to plant the feet, head tilted up toward the top.
export function climbPose(phase) {
  const p = emptyPose();
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  p.spine[0] = -0.12;
  p.neck[0] = 0.4;
  p.head[0] = 0.15;
  p['armL.shoulder'] = [2.45 + 0.45 * s, 0, -0.25];
  p['armR.shoulder'] = [2.45 - 0.45 * s, 0, 0.25];
  p['armL.elbow'][0] = 0.25 + 0.75 * Math.max(0, -s);
  p['armR.elbow'][0] = 0.25 + 0.75 * Math.max(0, s);
  p['armL.wrist'][0] = 0.3;
  p['armR.wrist'][0] = 0.3;
  p['legL.hip'][0] = 0.75 - 0.65 * s;
  p['legR.hip'][0] = 0.75 + 0.65 * s;
  p['legL.knee'][0] = -(0.5 + 1.0 * Math.max(0, -c));
  p['legR.knee'][0] = -(0.5 + 1.0 * Math.max(0, c));
  p['legL.ankle'][0] = 0.3;
  p['legR.ankle'][0] = 0.3;
  p.hips[2] = 0.06 * s;
  return p;
}

// Hero landing: deep crouch on one knee, one hand on the ground, the other
// arm swept back, head up.
export function landHardPose() {
  const p = emptyPose();
  p.height = -0.45;
  p.hips[0] = -0.3;
  p.spine[0] = -0.45;
  p.neck[0] = 0.55;
  p.head[0] = 0.2;
  p['legL.hip'] = [1.6, 0, -0.15];
  p['legL.knee'][0] = -2.2;
  p['legL.ankle'][0] = 0.5;
  p['legR.hip'] = [0.4, 0, 0.12];
  p['legR.knee'][0] = -1.95;
  p['legR.ankle'][0] = -0.4;
  p['armR.shoulder'] = [0.95, 0, 0.15];
  p['armR.elbow'][0] = 0.15;
  p['armR.wrist'][0] = -0.6;
  p['armL.shoulder'] = [-1.2, 0.2, -0.45];
  p['armL.elbow'][0] = 0.2;
  p['armL.wrist'][0] = -0.3;
  return p;
}

// Quick absorb: knees bend, arms come forward.
export function landSoftPose() {
  const p = emptyPose();
  p.height = -0.16;
  p.spine[0] = -0.3;
  p.neck[0] = 0.25;
  p['legL.hip'][0] = 0.6;
  p['legR.hip'][0] = 0.6;
  p['legL.knee'][0] = -1.1;
  p['legR.knee'][0] = -1.1;
  p['legL.ankle'][0] = 0.4;
  p['legR.ankle'][0] = 0.4;
  p['armL.shoulder'] = [0.2, 0, -0.35];
  p['armR.shoulder'] = [0.2, 0, 0.35];
  p['armL.elbow'][0] = 0.5;
  p['armR.elbow'][0] = 0.5;
  return p;
}

export function scalePose(p, k) {
  p.height *= k;
  for (const j of JOINTS) for (let i = 0; i < 3; i++) p[j][i] *= k;
}

export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));


// Build a pose from a compact spec: { joint: x | [x, y, z], height }.
export function P(spec) {
  const p = emptyPose();
  for (const [k, v] of Object.entries(spec)) {
    if (k === 'height') p.height = v;
    else p[k] = Array.isArray(v) ? [...v] : [v, 0, 0];
  }
  return p;
}

export function copyPose(p) {
  const out = emptyPose();
  blendInto(out, p, 1);
  return out;
}

// Left/right mirror: swap limbs and flip the sideways rotations.
export function mirrorPose(p) {
  const out = emptyPose();
  out.height = p.height;
  for (const j of JOINTS) {
    const src = j.includes('L.') ? j.replace('L.', 'R.') : j.includes('R.') ? j.replace('R.', 'L.') : j;
    out[j] = [p[src][0], -p[src][1], -p[src][2]];
  }
  return out;
}

const smooth = (t) => t * t * (3 - 2 * t);

// Sample keyframes [[t, pose], ...] (t from 0 to 1) with eased blending.
export function sampleClip(keys, t) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, a] = keys[i];
  const [t1, b] = keys[i + 1];
  const k = smooth(THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1));
  const out = emptyPose();
  blendInto(out, a, 1 - k);
  blendInto(out, b, k);
  return out;
}

// Standing: breathing, a slow weight shift between the feet, and a relaxed
// look around.
export function idlePose(t) {
  const breath = Math.sin(t * 2.2);
  const shift = Math.sin(t * 0.55);
  return P({
    hips: [0, 0.03 * Math.sin(t * 0.35), 0.035 * shift],
    spine: [-0.03, 0, -0.025 * shift],
    chest: [-0.02 * breath, 0, 0],
    neck: [0.02 * breath, 0.12 * Math.sin(t * 0.27), -0.02 * shift],
    'armL.shoulder': [0.04, 0.1, -0.12 - 0.02 * breath],
    'armR.shoulder': [0.04, -0.1, 0.12 + 0.02 * breath],
    'armL.elbow': 0.28,
    'armR.elbow': 0.28,
    'armL.wrist': [0, 0.2, 0],
    'armR.wrist': [0, -0.2, 0],
    'legL.hip': [0.05, 0.1, -0.05 - 0.03 * shift],
    'legR.hip': [-0.03, -0.1, 0.05 - 0.03 * shift],
    'legL.knee': -0.06 - 0.05 * Math.max(0, -shift),
    'legR.knee': -0.06 - 0.05 * Math.max(0, shift),
    height: -0.01 + 0.004 * breath - 0.01 * Math.abs(shift),
  });
}

// Gait shaping. Pure sine waves look mechanical, so cycles here use:
// - overlapping action: arms trail the legs, elbows trail the shoulders,
//   hands trail the elbows (each a little later in the cycle);
// - asymmetric curves: legs whip forward faster than they push back;
// - motion on several axes: arms cross the body as they swing forward and
//   the forearms twist, the spine sways and side-bends, the pelvis rolls;
// - slight left/right differences, as no one moves perfectly symmetrically.
const ARM_LAG = 0.28; // radians of cycle the arms trail the legs
const ELBOW_LAG = 0.55;
const HAND_LAG = 0.85;
const RIGHT_ARM = 0.93; // the right arm swings a little less than the left

// Leg swing with a quicker forward swing than the backward push.
const legCurve = (phase) => Math.sin(phase + 0.22 * Math.sin(phase));

// Thigh and shin lengths (animeModel.js), used to keep the stance foot on
// the ground when a pose bends the knees.
const THIGH = 0.43;
const SHIN = 0.42;
function legDrop(hipsX, hip, knee) {
  const a = hipsX + hip;
  return THIGH * Math.cos(a) + SHIN * Math.cos(a + knee) - (THIGH + SHIN);
}
// Lower the body so the longer (stance) leg just reaches the floor.
function plantFeet(p) {
  const hx = p.hips[0];
  p.height = Math.max(legDrop(hx, p['legL.hip'][0], p['legL.knee'][0]), legDrop(hx, p['legR.hip'][0], p['legR.knee'][0]));
  return p;
}
// Keep a foot roughly level with the ground whatever the leg angle.
const levelFoot = (hipsX, hip, knee) => -(hipsX + hip + knee);

// Ninja creep (slow walk): sunk low on bent knees, soft rolling steps that
// lift the knee and place the toes first, torso tipped forward, both arms
// held a little out in front with knife hands ready, head steady and alert.
export function walkPose(phase) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const ls = legCurve(phase);
  const sa = Math.sin(phase - ARM_LAG);
  const se = Math.sin(phase - ELBOW_LAG);
  const hipsX = -0.1;
  const lift = (x) => Math.max(0, Math.cos(phase - 0.15 + x)) ** 1.4;
  const hipL = 0.42 + 0.42 * ls;
  const hipR = 0.42 - 0.42 * ls;
  const kneeL = -(0.72 + 0.75 * lift(0));
  const kneeR = -(0.72 + 0.75 * lift(Math.PI));
  return plantFeet(P({
    hips: [hipsX, -0.07 * s, 0.045 * c],
    spine: [-0.4 + 0.01 * Math.cos(2 * phase), 0.02 * s, -0.025 * Math.cos(phase - 0.3)],
    chest: [-0.02, 0.1 * Math.sin(phase - 0.12), 0.012 * c],
    neck: [0.4, -0.05 * s, -0.02 * c],
    head: [0.08, -0.025 * s, 0.01 * c],
    'legL.hip': [hipL, 0.05, -0.08],
    'legR.hip': [hipR, -0.05, 0.08],
    'legL.knee': kneeL,
    'legR.knee': kneeR,
    // Toes reach down as the foot swings in, then the foot rolls flat.
    'legL.ankle': levelFoot(hipsX, hipL, kneeL) - 0.35 * lift(0),
    'legR.ankle': levelFoot(hipsX, hipR, kneeR) - 0.35 * lift(Math.PI),
    'armL.shoulder': [0.42 - 0.12 * sa, -0.2, -0.3],
    'armR.shoulder': [0.34 + 0.12 * RIGHT_ARM * sa, 0.2, 0.28],
    'armL.elbow': 1.05 + 0.12 * Math.max(0, -se),
    'armR.elbow': 0.95 + 0.12 * Math.max(0, se),
    'armL.wrist': [0.12, 0.55, 0.1],
    'armR.wrist': [0.1, -0.55, -0.1],
  }));
}

// Ninja dash (normal run speed): low and gliding rather than bouncing, torso
// driven forward, long sweeping strides with the knees staying bent, the
// lead (left) arm guarding across the front with a knife hand and the right
// arm swept back behind the body. Asymmetric on purpose: it reads as a
// fighting stance in motion, not a jog.
export function jogPose(phase) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const ls = legCurve(phase);
  const sa = Math.sin(phase - ARM_LAG * 0.8);
  const se = Math.sin(phase - ELBOW_LAG * 0.8);
  const sh = Math.sin(phase - HAND_LAG * 0.8);
  const hipsX = -0.16;
  const fold = (x) => Math.max(0, Math.cos(phase - 0.2 + x)) ** 1.3;
  const hipL = 0.42 + 0.82 * ls;
  const hipR = 0.42 - 0.82 * ls;
  const kneeL = -(0.45 + 1.35 * fold(0));
  const kneeR = -(0.45 + 1.35 * fold(Math.PI));
  const p = plantFeet(P({
    hips: [hipsX, -0.11 * s, 0.04 * c],
    spine: [-0.44 + 0.015 * Math.cos(2 * phase - 0.3), 0.025 * s, -0.03 * Math.cos(phase - 0.35)],
    chest: [-0.06, -0.12 + 0.1 * Math.sin(phase - 0.1), 0.02 * c], // shoulders turned a little, guard side forward
    neck: [0.5 - 0.02 * Math.cos(2 * phase - 0.3), 0.08 - 0.06 * s, -0.02 * c],
    head: [0.14, 0.03 - 0.03 * s, 0.012 * c],
    'legL.hip': [hipL, 0.04 * s, -0.05],
    'legR.hip': [hipR, 0.04 * s, 0.05],
    'legL.knee': kneeL,
    'legR.knee': kneeR,
    // Flat, skimming feet with a toe push-off behind.
    'legL.ankle': 0.6 * levelFoot(hipsX, hipL, kneeL) - 0.35 * Math.max(0, -s),
    'legR.ankle': 0.6 * levelFoot(hipsX, hipR, kneeR) - 0.35 * Math.max(0, s),
    // Guard arm: forearm across the front, knife hand at chest height.
    'armL.shoulder': [1.05 - 0.1 * sa, -0.5, -0.3 - 0.04 * sh],
    'armL.elbow': 1.35 + 0.1 * -se,
    'armL.wrist': [0.1 + 0.08 * sh, 0.5, 0.2],
    // Trailing arm: swept back and out, hand flat behind.
    'armR.shoulder': [-0.95 + 0.1 * RIGHT_ARM * sa, -0.15, 0.32 + 0.04 * sh],
    'armR.elbow': 0.18 + 0.08 * Math.max(0, se),
    'armR.wrist': [-0.35 - 0.1 * sh, -0.2, 0],
  }));
  p.height += 0.012 * Math.abs(s) ** 0.8; // the faintest float between steps
  return p;
}

// Speed vault (one hand planted, legs swung over to the side). Authored
// for the right hand; mirror for a left-hand vault.
export const VAULT_CLIP = [
  [0, P({
    spine: -0.4, neck: 0.4, hips: [-0.05, 0.25, 0],
    'armR.shoulder': [1.35, 0, 0.12], 'armR.elbow': 0.15, 'armR.wrist': -0.8,
    'armL.shoulder': [-0.5, 0, -0.55], 'armL.elbow': 0.5,
    'legL.hip': 1.3, 'legL.knee': -1.5, 'legR.hip': -0.25, 'legR.knee': -0.7, 'legR.ankle': -0.4,
  })],
  [0.42, P({
    hips: [0, 0.95, 0.55], spine: [-0.2, 0, 0.15], chest: [0, -0.4, 0], neck: [0.25, -0.55, 0],
    'armR.shoulder': [0.3, 0, 0.55], 'armR.elbow': 0, 'armR.wrist': -1.0,
    'armL.shoulder': [0.5, 0, -1.55], 'armL.elbow': 0.3,
    'legL.hip': [1.4, 0, -0.6], 'legL.knee': -1.5, 'legR.hip': [1.25, 0, -0.55], 'legR.knee': -1.75,
    'legL.ankle': -0.3, 'legR.ankle': -0.3, height: 0.05,
  })],
  [0.75, P({
    hips: [0, 0.35, 0.12], spine: -0.18, chest: [0, -0.15, 0], neck: [0.2, -0.2, 0],
    'armR.shoulder': [-0.65, 0, 0.6], 'armR.elbow': 0.3,
    'armL.shoulder': [0.35, 0, -0.95], 'armL.elbow': 0.4,
    'legL.hip': 0.85, 'legL.knee': -0.6, 'legR.hip': 0.15, 'legR.knee': -0.95, 'legR.ankle': -0.3,
  })],
  [1, emptyPose()],
];

// Mantle: reach for the ledge, push down on it with the knee driving up,
// then step through and rise.
export const MANTLE_CLIP = [
  [0, P({
    spine: -0.05, neck: 0.5,
    'armL.shoulder': [2.7, 0, -0.3], 'armR.shoulder': [2.7, 0, 0.3], 'armL.elbow': 0.4, 'armR.elbow': 0.4,
    'legL.hip': 0.3, 'legL.knee': -0.45, 'legR.hip': 0.1, 'legR.knee': -0.3, 'legL.ankle': -0.3, 'legR.ankle': -0.3,
  })],
  [0.32, P({
    hips: -0.15, spine: -0.65, chest: -0.1, neck: 0.65,
    'armL.shoulder': [-0.35, 0, -0.4], 'armR.shoulder': [-0.35, 0, 0.4], 'armL.elbow': 1.7, 'armR.elbow': 1.7,
    'armL.wrist': 0.6, 'armR.wrist': 0.6,
    'legL.hip': 1.75, 'legL.knee': -2.15, 'legR.hip': 0.95, 'legR.knee': -1.8, height: 0.05,
  })],
  [0.66, P({
    spine: -0.35, neck: 0.35,
    'armL.shoulder': [0.55, 0, -0.45], 'armR.shoulder': [0.35, 0, 0.5], 'armL.elbow': 0.7, 'armR.elbow': 0.6,
    'legL.hip': 1.1, 'legL.knee': -1.0, 'legR.hip': -0.3, 'legR.knee': -0.95, 'legR.ankle': -0.45,
  })],
  [1, emptyPose()],
];
