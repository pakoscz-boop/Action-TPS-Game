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

// Wall run (Mirror's Edge style), drawn for a wall on the RIGHT; mirror it
// for a wall on the left. The whole body is also rolled away from the wall
// at the hips by the animator, so the feet strike the wall while the head
// stays out over the street. Legs run a long, high-kneed stride; the arm on
// the wall side trails low and out, fingertips toward the wall; the outer
// arm pumps across the body for balance.
export function wallRunPose(phase) {
  const p = emptyPose();
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  p['legL.hip'][0] = 0.45 + s * 0.95;
  p['legR.hip'][0] = 0.45 - s * 0.95;
  p['legL.knee'][0] = -(0.45 + 1.7 * Math.max(0, c));
  p['legR.knee'][0] = -(0.45 + 1.7 * Math.max(0, -c));
  p['legL.ankle'][0] = -0.35 * Math.max(0, -s) + 0.25 * Math.max(0, c);
  p['legR.ankle'][0] = -0.35 * Math.max(0, s) + 0.25 * Math.max(0, -c);
  // Legs splay a little toward the wall so the soles land flat on it.
  p['legL.hip'][2] = 0.1;
  p['legR.hip'][2] = 0.24;
  // Wall-side (right) arm: low, back and out toward the wall, hand open.
  p['armR.shoulder'] = [-0.4 + 0.08 * s, -0.1, 0.42];
  p['armR.elbow'][0] = 0.45;
  p['armR.wrist'] = [-0.2, 0, -0.35];
  // Outer (left) arm pumps forward and across with the stride.
  p['armL.shoulder'] = [0.45 + 0.75 * s, 0.25, -0.2 - 0.1 * Math.max(0, s)];
  p['armL.elbow'][0] = 1.15 - 0.35 * s;
  p['armL.wrist'][0] = -0.1;
  // Torso: forward lean, chest turned slightly toward the run, head level
  // and looking ahead (the neck takes back part of the hip roll).
  p.hips[0] = -0.08;
  p.hips[1] = -s * 0.12;
  p.spine[0] = -0.38;
  p.spine[2] = 0.06;
  p.chest[1] = s * 0.1 + 0.08;
  p.neck[0] = 0.32;
  p.neck[2] = -0.22;
  p.head[0] = 0.12;
  p.head[2] = -0.1;
  p.height = -0.04 + 0.04 * Math.abs(s);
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

// Free, natural arm swing for walking and jogging (no guard): each arm
// swings opposite its leg and trails it slightly, elbows bend more on the
// forward swing, hands follow late, the chest counter-rotates against the
// hips, and the shoulders hang loose and a little out from the body.
// amp: swing size (radians); bend: resting elbow bend.
function withFreeArms(base, phase, amp, bend) {
  const a = legCurve(phase - ARM_LAG); // >0 while the left leg is forward
  const e = Math.sin(phase - ELBOW_LAG);
  const h = Math.sin(phase - HAND_LAG);
  const L = -a * amp; // left arm back while the left leg is forward
  const R = a * amp * RIGHT_ARM;
  base['armL.shoulder'] = [L + 0.04, 0.06 * a, -0.13 - 0.03 * Math.abs(a)];
  base['armR.shoulder'] = [R + 0.04, 0.06 * a, 0.12 + 0.03 * Math.abs(a)];
  base['armL.elbow'] = [bend + 0.35 * amp * Math.max(0, -e) + 0.08 * amp, 0, 0];
  base['armR.elbow'] = [bend + 0.35 * amp * RIGHT_ARM * Math.max(0, e) + 0.08 * amp, 0, 0];
  base['armL.wrist'] = [-0.05 + 0.15 * h, 0.1, 0];
  base['armR.wrist'] = [-0.05 - 0.15 * h, -0.1, 0];
  base.chest = [0.02, base.chest[1] - 0.12 * amp * a, base.chest[2]];
  base.neck = [0.04, base.neck[1] + 0.07 * amp * a, base.neck[2]];
  return base;
}

// Springy step height: the body rises off each push like a boxer's bounce.
const spring = (phase, amount) => amount * Math.abs(Math.sin(phase)) ** 0.7;

// Light stance walk (slow walk): up on the balls of the feet, knees soft and
// springy, feet staying apart and never crossing, quick short steps with a
// little bounce on each one, arms swinging freely.
export function walkPose(phase) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const ls = legCurve(phase);
  const hipsX = -0.05;
  const lift = (x) => Math.max(0, Math.cos(phase - 0.15 + x)) ** 1.5;
  const hipL = 0.26 + 0.32 * ls;
  const hipR = 0.26 - 0.32 * ls;
  const kneeL = -(0.45 + 0.6 * lift(0));
  const kneeR = -(0.45 + 0.6 * lift(Math.PI));
  const p = plantFeet(P({
    hips: [hipsX, -0.05 * s - 0.08, 0.04 * c],
    spine: [-0.14 + 0.01 * Math.cos(2 * phase), 0.02 * s, -0.02 * Math.cos(phase - 0.3)],
    'legL.hip': [hipL, 0.1, -0.12],
    'legR.hip': [hipR, -0.04, 0.11],
    'legL.knee': kneeL,
    'legR.knee': kneeR,
    // Heels up: the weight stays on the balls of the feet.
    'legL.ankle': levelFoot(hipsX, hipL, kneeL) - 0.32 - 0.2 * lift(0),
    'legR.ankle': levelFoot(hipsX, hipR, kneeR) - 0.32 - 0.2 * lift(Math.PI),
  }));
  withFreeArms(p, phase, 0.38, 0.28);
  p.height += 0.03 + spring(phase, 0.035); // raised heels, then the bounce
  return p;
}

// Light combat advance (normal WASD speed): fast, springy steps on the balls
// of the feet, body tipped into the movement, arms swinging freely
// with the footwork.
export function jogPose(phase) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const ls = legCurve(phase);
  const hipsX = -0.1;
  const fold = (x) => Math.max(0, Math.cos(phase - 0.2 + x)) ** 1.3;
  const hipL = 0.34 + 0.62 * ls;
  const hipR = 0.34 - 0.62 * ls;
  const kneeL = -(0.4 + 1.25 * fold(0));
  const kneeR = -(0.4 + 1.25 * fold(Math.PI));
  const p = plantFeet(P({
    hips: [hipsX, -0.08 * s - 0.07, 0.035 * c],
    spine: [-0.26 + 0.015 * Math.cos(2 * phase - 0.3), 0.02 * s, -0.025 * Math.cos(phase - 0.35)],
    'legL.hip': [hipL, 0.07, -0.08],
    'legR.hip': [hipR, -0.03, 0.07],
    'legL.knee': kneeL,
    'legR.knee': kneeR,
    'legL.ankle': 0.6 * levelFoot(hipsX, hipL, kneeL) - 0.3 - 0.3 * Math.max(0, -s),
    'legR.ankle': 0.6 * levelFoot(hipsX, hipR, kneeR) - 0.3 - 0.3 * Math.max(0, s),
  }));
  withFreeArms(p, phase, 0.75, 0.75);
  p.neck[0] += 0.2; // lift the eyes against the forward lean
  p.height += 0.03 + spring(phase, 0.05);
  return p;
}

// Fast vault (taken at a run), like a chase-game pallet vault: the body
// stays facing forward and low, both hands slap down on the top, the legs
// tuck and sweep over together past one side, then the feet reach for the
// ground and the runner catches the landing leaning forward and keeps
// running. Authored with the legs passing on the left; mirror alternates.
// Times are a share of the clip (path ~77%, landing recovery after).
export const VAULT_CLIP = [
  // Last stride: chest dips toward the obstacle, both arms reach for it.
  [0, P({
    hips: -0.1, spine: -0.55, neck: 0.55,
    'armL.shoulder': [1.25, 0, -0.2], 'armR.shoulder': [1.25, 0, 0.2], 'armL.elbow': 0.35, 'armR.elbow': 0.35,
    'armL.wrist': -0.5, 'armR.wrist': -0.5,
    'legL.hip': 0.9, 'legL.knee': -0.9, 'legR.hip': -0.35, 'legR.knee': -0.45, 'legR.ankle': -0.5,
    height: -0.06,
  })],
  // Hands planted on the top, shoulders over them; take-off, knees tucking up.
  [0.18, P({
    hips: [-0.15, 0.2, 0.15], spine: -0.75, chest: -0.1, neck: 0.75,
    'armL.shoulder': [0.85, 0, -0.15], 'armR.shoulder': [0.85, 0, 0.15], 'armL.elbow': 0.05, 'armR.elbow': 0.05,
    'armL.wrist': -1.25, 'armR.wrist': -1.25,
    'legL.hip': [1.5, 0, -0.25], 'legL.knee': -1.9, 'legR.hip': [1.2, 0, -0.35], 'legR.knee': -2.0,
    'legL.ankle': 0.2, 'legR.ankle': 0.2, height: 0.02,
  })],
  // Over the top: weight on the straight arms, legs swept through together
  // past the left side, body leaning back a little over the hands.
  [0.38, P({
    hips: [0, 0.45, 0.4], spine: [-0.35, 0, -0.1], chest: [0, -0.2, 0], neck: [0.35, -0.3, 0],
    'armL.shoulder': [0.0, 0, -0.25], 'armR.shoulder': [0.1, 0, 0.3], 'armL.elbow': 0.05, 'armR.elbow': 0.05,
    'armL.wrist': -1.3, 'armR.wrist': -1.3,
    'legL.hip': [1.35, 0, -0.55], 'legL.knee': -1.0, 'legR.hip': [1.25, 0, -0.65], 'legR.knee': -1.2,
    'legL.ankle': -0.2, 'legR.ankle': -0.2, height: 0.04,
  })],
  // Hands push off, feet reach down for the ground, arms come up for balance.
  [0.58, P({
    hips: [0, 0.2, 0.15], spine: -0.2, neck: 0.25,
    'armL.shoulder': [0.45, 0, -0.75], 'armR.shoulder': [-0.2, 0, 0.7], 'armL.elbow': 0.6, 'armR.elbow': 0.4,
    'legL.hip': 0.55, 'legL.knee': -0.3, 'legL.ankle': 0.15, 'legR.hip': 0.85, 'legR.knee': -1.2,
  })],
  // Touchdown: knees give, chest pitches forward to catch the momentum.
  [0.76, P({
    hips: [-0.05, 0.08, 0], spine: -0.45, neck: 0.45,
    'armL.shoulder': [0.7, 0, -0.35], 'armR.shoulder': [-0.55, 0, 0.35], 'armL.elbow': 0.9, 'armR.elbow': 0.6,
    'legL.hip': 0.95, 'legL.knee': -1.0, 'legL.ankle': 0.3, 'legR.hip': -0.1, 'legR.knee': -0.8, 'legR.ankle': -0.3,
    height: -0.14,
  })],
  [1, emptyPose()],
];

// Step-over vault (taken slowly): hands plant on the top, the lead foot
// steps up onto it, the body rolls over that leg while the trailing leg
// swings across, then steps down the far side.
export const VAULT_STEP_CLIP = [
  [0, P({
    spine: -0.35, neck: 0.35,
    'armL.shoulder': [1.0, 0, -0.2], 'armR.shoulder': [1.0, 0, 0.2], 'armL.elbow': 0.4, 'armR.elbow': 0.4,
    'armL.wrist': -0.6, 'armR.wrist': -0.6,
    'legL.hip': 0.5, 'legL.knee': -0.6, 'legR.hip': -0.1, 'legR.knee': -0.3,
  })],
  // Hands on the top, lead knee lifted high onto it.
  [0.22, P({
    hips: -0.1, spine: -0.6, neck: 0.55,
    'armL.shoulder': [0.65, 0, -0.2], 'armR.shoulder': [0.65, 0, 0.2], 'armL.elbow': 0.25, 'armR.elbow': 0.25,
    'armL.wrist': -1.2, 'armR.wrist': -1.2,
    'legL.hip': 1.7, 'legL.knee': -2.1, 'legL.ankle': 0.3, 'legR.hip': 0.0, 'legR.knee': -0.35, 'legR.ankle': -0.4,
    height: -0.05,
  })],
  // Weight over the lead leg on top, trailing leg swinging across.
  [0.45, P({
    hips: [0, 0.2, 0.05], spine: -0.45, neck: 0.45,
    'armL.shoulder': [0.1, 0, -0.3], 'armR.shoulder': [0.1, 0, 0.3], 'armL.elbow': 0.15, 'armR.elbow': 0.15,
    'armL.wrist': -1.1, 'armR.wrist': -1.1,
    'legL.hip': 0.9, 'legL.knee': -1.4, 'legL.ankle': 0.2, 'legR.hip': [1.2, 0, -0.25], 'legR.knee': -1.6,
  })],
  // Lead leg reaches down the far side, trailing knee still up.
  [0.66, P({
    spine: -0.2, neck: 0.2,
    'armL.shoulder': [0.4, 0, -0.45], 'armR.shoulder': [-0.1, 0, 0.45], 'armL.elbow': 0.5, 'armR.elbow': 0.4,
    'legL.hip': 0.35, 'legL.knee': -0.25, 'legL.ankle': 0.1, 'legR.hip': 1.1, 'legR.knee': -1.4,
  })],
  [0.84, P({
    spine: -0.15, neck: 0.15,
    'armL.shoulder': [0.25, 0, -0.2], 'armR.shoulder': [-0.15, 0, 0.2], 'armL.elbow': 0.4, 'armR.elbow': 0.4,
    'legL.hip': 0.25, 'legL.knee': -0.4, 'legR.hip': 0.3, 'legR.knee': -0.7,
    height: -0.06,
  })],
  [1, emptyPose()],
];

// Mantle: reach for the ledge, push down on it with the knee driving up,
// then step through and rise.
// Wall kick: the body meets the wall facing it with one foot planted high on
// the wall, sinks into the plant (knee coils, arms wind back), then the
// planted leg drives out straight and the arms whip up as it springs off,
// turning into a new jump with the other knee driving up. The animator holds
// the body against the wall for the plant and turns it to face the new
// direction on push-off.
export const WALL_KICK_CLIP = [
  [0, P({
    hips: 0.05, spine: 0.12, neck: 0.25,
    'armL.shoulder': [1.3, 0, -0.35], 'armR.shoulder': [1.1, 0, 0.35], 'armL.elbow': 0.6, 'armR.elbow': 0.7,
    'legR.hip': [1.35, 0, 0.1], 'legR.knee': -1.6, 'legR.ankle': 0.3,
    'legL.hip': 0.35, 'legL.knee': -0.9, 'legL.ankle': -0.3,
  })],
  [0.22, P({
    hips: 0.1, spine: 0.22, chest: 0.05, neck: 0.2,
    'armL.shoulder': [-0.55, 0, -0.45], 'armR.shoulder': [-0.7, 0, 0.45], 'armL.elbow': 1.0, 'armR.elbow': 1.1,
    'legR.hip': [1.55, 0, 0.12], 'legR.knee': -2.05, 'legR.ankle': 0.4,
    'legL.hip': 0.55, 'legL.knee': -1.3, 'legL.ankle': -0.2,
    height: 0.06,
  })],
  [0.42, P({
    hips: -0.05, spine: -0.1, neck: 0.35,
    'armL.shoulder': [2.5, 0, -0.35], 'armR.shoulder': [2.3, 0, 0.4], 'armL.elbow': 0.35, 'armR.elbow': 0.4,
    'legR.hip': [0.5, 0, 0.05], 'legR.knee': -0.15, 'legR.ankle': -0.55,
    'legL.hip': 1.1, 'legL.knee': -1.5,
    height: 0.04,
  })],
  [0.7, P({
    spine: -0.25, neck: 0.4,
    'armL.shoulder': [1.0, 0, -0.5], 'armR.shoulder': [0.3, 0, 0.55], 'armL.elbow': 0.8, 'armR.elbow': 0.5,
    'legL.hip': 1.25, 'legL.knee': -1.7, 'legL.ankle': -0.2,
    'legR.hip': -0.25, 'legR.knee': -0.7, 'legR.ankle': -0.4,
  })],
  [1, emptyPose()],
];

// Jump take-off powered by the legs: a quick dip into the knees with the
// arms swinging back, both legs driving straight with the toes pointing as
// the arms whip up, then the lead knee springs up toward the chest (the
// bounce) and the trail leg stays long, flowing into the air pose.
export const JUMP_PUSH_CLIP = [
  [0, P({
    hips: -0.1, spine: -0.3, neck: 0.3,
    'armL.shoulder': [-0.7, 0, -0.25], 'armR.shoulder': [-0.75, 0, 0.25], 'armL.elbow': 0.5, 'armR.elbow': 0.5,
    'legL.hip': 0.95, 'legL.knee': -1.55, 'legL.ankle': 0.55,
    'legR.hip': 0.9, 'legR.knee': -1.5, 'legR.ankle': 0.55,
    height: -0.2,
  })],
  [0.2, P({
    hips: 0.02, spine: 0.05, neck: 0.15,
    'armL.shoulder': [2.3, 0, -0.3], 'armR.shoulder': [2.2, 0, 0.3], 'armL.elbow': 0.4, 'armR.elbow': 0.45,
    'legL.hip': 0.05, 'legL.knee': -0.05, 'legL.ankle': -0.75,
    'legR.hip': -0.05, 'legR.knee': -0.05, 'legR.ankle': -0.8,
    height: 0.04,
  })],
  [0.55, P({
    spine: -0.12, neck: 0.25,
    'armL.shoulder': [1.3, 0, -0.45], 'armR.shoulder': [0.7, 0, 0.45], 'armL.elbow': 0.9, 'armR.elbow': 0.7,
    'legL.hip': 1.5, 'legL.knee': -1.9, 'legL.ankle': -0.2,
    'legR.hip': -0.2, 'legR.knee': -0.45, 'legR.ankle': -0.6,
  })],
  [1, emptyPose()],
];

export const MANTLE_CLIP = [
  // Reach: both hands up to the edge.
  [0, P({
    spine: -0.05, neck: 0.5,
    'armL.shoulder': [2.7, 0, -0.3], 'armR.shoulder': [2.7, 0, 0.3], 'armL.elbow': 0.35, 'armR.elbow': 0.35,
    'legL.hip': 0.35, 'legL.knee': -0.5, 'legR.hip': 0.1, 'legR.knee': -0.3, 'legL.ankle': -0.3, 'legR.ankle': -0.3,
  })],
  // Pull: hands on the edge at chest height, elbows bent, a knee coming up.
  [0.2, P({
    spine: -0.25, chest: -0.05, neck: 0.55,
    'armL.shoulder': [1.55, 0, -0.3], 'armR.shoulder': [1.55, 0, 0.3], 'armL.elbow': 1.85, 'armR.elbow': 1.85,
    'armL.wrist': 0.4, 'armR.wrist': 0.4,
    'legL.hip': 0.75, 'legL.knee': -1.1, 'legR.hip': 0.25, 'legR.knee': -0.6, 'legL.ankle': -0.2, 'legR.ankle': -0.4,
  })],
  // Press: hips at the edge, arms pushing down, the lead knee driving onto the top.
  [0.46, P({
    hips: -0.15, spine: -0.65, chest: -0.1, neck: 0.65,
    'armL.shoulder': [-0.3, 0, -0.35], 'armR.shoulder': [-0.3, 0, 0.35], 'armL.elbow': 0.9, 'armR.elbow': 0.9,
    'armL.wrist': 0.7, 'armR.wrist': 0.7,
    'legL.hip': 1.75, 'legL.knee': -2.15, 'legR.hip': 0.7, 'legR.knee': -1.5, height: 0.05,
  })],
  // Step through and rise onto the top.
  [0.7, P({
    spine: -0.35, neck: 0.35,
    'armL.shoulder': [0.55, 0, -0.45], 'armR.shoulder': [0.35, 0, 0.5], 'armL.elbow': 0.7, 'armR.elbow': 0.6,
    'legL.hip': 1.0, 'legL.knee': -1.0, 'legR.hip': -0.3, 'legR.knee': -0.95, 'legR.ankle': -0.45,
  })],
  [1, emptyPose()],
];

// Dash (facing the dash direction): a quick dip to load, an explosive
// push off the back leg with the body thrown low and forward and the arms
// swept back, a skim with the legs gathered, then a planted catch that
// brings the guard back up. Times are a share of dashClipDuration; the burst
// itself covers about the first 45%.
export const DASH_CLIP = [
  [0, P({
    hips: -0.05, spine: -0.35, neck: 0.25,
    'armL.shoulder': [0.4, 0, -0.35], 'armR.shoulder': [0.3, 0, 0.35], 'armL.elbow': 1.3, 'armR.elbow': 1.3,
    'legL.hip': 0.75, 'legL.knee': -1.25, 'legL.ankle': 0.4,
    'legR.hip': 0.55, 'legR.knee': -1.15, 'legR.ankle': 0.45,
    height: -0.16,
  })],
  [0.12, P({
    hips: -0.15, spine: -0.8, chest: -0.12, neck: 0.75,
    'armL.shoulder': [-1.15, 0, -0.3], 'armR.shoulder': [-1.2, 0, 0.3], 'armL.elbow': 0.2, 'armR.elbow': 0.25,
    'armL.wrist': -0.35, 'armR.wrist': -0.35,
    'legL.hip': 1.15, 'legL.knee': -1.35, 'legL.ankle': 0.1,
    'legR.hip': -0.65, 'legR.knee': -0.25, 'legR.ankle': -0.7,
    height: -0.14,
  })],
  [0.42, P({
    hips: -0.1, spine: -0.62, chest: -0.08, neck: 0.6,
    'armL.shoulder': [-1.0, 0, -0.4], 'armR.shoulder': [-1.05, 0, 0.4], 'armL.elbow': 0.35, 'armR.elbow': 0.4,
    'armL.wrist': -0.25, 'armR.wrist': -0.25,
    'legL.hip': 0.95, 'legL.knee': -1.45, 'legL.ankle': 0.15,
    'legR.hip': 0.15, 'legR.knee': -1.25, 'legR.ankle': -0.2,
    height: -0.1,
  })],
  [0.62, P({
    hips: 0.08, spine: -0.22, neck: 0.25,
    'armL.shoulder': [0.6, 0, -0.3], 'armR.shoulder': [-0.2, 0, 0.45], 'armL.elbow': 1.4, 'armR.elbow': 0.9,
    'legL.hip': 0.9, 'legL.knee': -1.2, 'legL.ankle': 0.35,
    'legR.hip': -0.35, 'legR.knee': -0.7, 'legR.ankle': -0.25,
    height: -0.18,
  })],
  [1, emptyPose()],
];

// Back dash (keeps facing the aim): a hop backward with the chest pulled
// up and back, the legs reaching behind to catch, arms forward for balance.
export const BACKDASH_CLIP = [
  [0, P({
    spine: -0.25, neck: 0.15,
    'armL.shoulder': [0.5, 0, -0.3], 'armR.shoulder': [0.45, 0, 0.3], 'armL.elbow': 1.3, 'armR.elbow': 1.3,
    'legL.hip': 0.7, 'legL.knee': -1.2, 'legL.ankle': 0.4, 'legR.hip': 0.6, 'legR.knee': -1.2, 'legR.ankle': 0.4,
    height: -0.15,
  })],
  [0.14, P({
    hips: 0.12, spine: 0.32, chest: 0.1, neck: -0.2,
    'armL.shoulder': [1.25, 0, -0.35], 'armR.shoulder': [1.15, 0, 0.35], 'armL.elbow': 0.55, 'armR.elbow': 0.6,
    'legL.hip': 0.55, 'legL.knee': -0.25, 'legL.ankle': -0.55,
    'legR.hip': -0.35, 'legR.knee': -0.9, 'legR.ankle': -0.3,
    height: -0.04,
  })],
  [0.45, P({
    hips: 0.08, spine: 0.18, neck: -0.08,
    'armL.shoulder': [0.95, 0, -0.45], 'armR.shoulder': [0.85, 0, 0.45], 'armL.elbow': 0.9, 'armR.elbow': 0.9,
    'legL.hip': 0.2, 'legL.knee': -0.7, 'legL.ankle': -0.2,
    'legR.hip': -0.55, 'legR.knee': -0.6, 'legR.ankle': -0.2,
    height: -0.08,
  })],
  [0.66, P({
    spine: -0.3, neck: 0.25,
    'armL.shoulder': [0.6, 0, -0.35], 'armR.shoulder': [0.5, 0, 0.35], 'armL.elbow': 1.35, 'armR.elbow': 1.3,
    'legL.hip': 0.75, 'legL.knee': -1.25, 'legL.ankle': 0.4, 'legR.hip': 0.25, 'legR.knee': -1.15, 'legR.ankle': 0.45,
    height: -0.2,
  })],
  [1, emptyPose()],
];
