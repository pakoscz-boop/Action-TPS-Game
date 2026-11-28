import * as THREE from 'three';
import { TEAM_COLORS } from '../map/buildArena.js';
import { createAnimeModel } from './animeModel.js';

// Player character: the anime model from animeModel.js plus a procedural
// animator. Animation is purely visual. It reads the player's state
// (velocity, grounded, aim) and never moves the player, so physics stays
// the single source of truth for movement.
//
// Poses are built per state (idle, run, air) and blended with smoothed
// weights, then landing, flip and aim layers are applied on top.

export const CHARACTER_CONFIG = {
  strideLength: 2.4, // meters per full run cycle (two steps) at jog speed
  sprintStrideLength: 3.3, // longer strides when sprinting
  turnSpeed: 20, // how fast the body turns to face the aim direction (1/s)
  blendSpeed: 12, // how fast poses blend between states (1/s)
  hardLandingSpeed: 11, // fall speed (m/s) at or above which the hero landing plays
  hardLandingDuration: 0.7, // seconds, three-point landing
  softLandingDuration: 0.3, // seconds, knee-bend landing
  flipLaunchSpeed: 14, // vertical launch speed (m/s) that triggers a front flip (jump pads)
  flipDuration: 0.75, // seconds, jump-pad flip
  sprintFlipSpeed: 11, // horizontal speed (m/s) at which a jump becomes a ninja flip
  sprintFlipDuration: 0.55, // seconds, fits inside a normal jump's airtime
  wallJumpFlipDuration: 0.5, // seconds, back tuck when kicking off a wall
  climbCycleLength: 1.3, // meters climbed per full hand-over-hand cycle
};

const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'armL.shoulder', 'armL.elbow', 'armL.wrist', 'armR.shoulder', 'armR.elbow', 'armR.wrist',
  'legL.hip', 'legL.knee', 'legL.ankle', 'legR.hip', 'legR.knee', 'legR.ankle',
];

const emptyPose = () => {
  const p = { height: 0 };
  for (const j of JOINTS) p[j] = [0, 0, 0];
  return p;
};

function blendInto(out, pose, w) {
  if (w <= 0) return;
  out.height += pose.height * w;
  for (const j of JOINTS) for (let i = 0; i < 3; i++) out[j][i] += pose[j][i] * w;
}

function idlePose(t) {
  const p = emptyPose();
  const breath = Math.sin(t * 2.2);
  p.spine[0] = -0.03;
  p.chest[0] = -0.02 * breath;
  p.neck[0] = 0.02 * breath;
  p['armL.shoulder'] = [0.05, 0, -0.14 - 0.02 * breath];
  p['armR.shoulder'] = [0.05, 0, 0.14 + 0.02 * breath];
  p['armL.elbow'][0] = 0.3;
  p['armR.elbow'][0] = 0.3;
  p['legL.hip'] = [0.04, 0.08, -0.06];
  p['legR.hip'] = [-0.04, -0.08, 0.06];
  p['legL.knee'][0] = -0.06;
  p['legR.knee'][0] = -0.06;
  p.height = -0.01 + 0.004 * breath;
  return p;
}

// Run cycle in the anime "ninja run" style: torso pitched far forward, head
// up looking ahead, arms swept straight back behind the body, long reaching
// strides with high knees. phase advances 2π per two steps; sprint is 0..1.
function runPose(phase, sprint) {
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
  p['armL.shoulder'] = [back + 0.04 * s, 0.25, -0.22];
  p['armR.shoulder'] = [back - 0.04 * s, -0.25, 0.22];
  p['armL.elbow'][0] = 0.1;
  p['armR.elbow'][0] = 0.1;
  p['armL.wrist'][0] = -0.35; // palms flick up behind
  p['armR.wrist'][0] = -0.35;

  // Torso pitched hard forward from the hips, head raised to look ahead.
  p.hips[0] = -0.12 - 0.06 * sprint;
  p.spine[0] = -(0.62 + 0.14 * sprint);
  p.chest[0] = -0.05;
  p.hips[1] = -s * 0.14; // hips rotate with the stride, shoulders stay square
  p.hips[2] = c * 0.04;
  p.chest[1] = s * 0.08;
  p.neck[0] = 0.5 + 0.14 * sprint;
  p.head[0] = 0.18;
  // Low, driving stance; highest mid-flight between steps.
  p.height = -0.09 + 0.05 * Math.abs(s);
  return p;
}

// Airborne poses. Moving jumps use a ninja leap (torso forward, arms swept
// back, lead knee up, trail leg stretched behind); standing jumps tuck both
// knees. Both open into a balanced falling pose that reaches for the ground.
function riseNinja() {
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

function riseStanding() {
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
function tuckPose() {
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

function fallPose() {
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
function airPose(vy, lunge) {
  const out = emptyPose();
  const t = THREE.MathUtils.clamp((vy + 2) / 7, 0, 1); // 1 = rising
  blendInto(out, riseNinja(), t * lunge);
  blendInto(out, riseStanding(), t * (1 - lunge));
  blendInto(out, fallPose(), 1 - t);
  return out;
}

// Running up a wall hand over hand: arms reach overhead in turn, knees
// drive up to plant the feet, head tilted up toward the top.
function climbPose(phase) {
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
function landHardPose() {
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
function landSoftPose() {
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

function scalePose(p, k) {
  p.height *= k;
  for (const j of JOINTS) for (let i = 0; i < 3; i++) p[j][i] *= k;
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

export function createCharacter(team = 'blue') {
  const model = createAnimeModel(TEAM_COLORS[team]);
  const J = model.joints;
  const nodes = {};
  for (const name of JOINTS) {
    const [a, b] = name.split('.');
    nodes[name] = b ? J[a][b] : J[a];
  }
  const hipsBaseY = J.hips.position.y;

  const state = {
    time: 0,
    facing: 0,
    phase: 0,
    runW: 0,
    airW: 0,
    sprint: 0,
    legYaw: 0,
    land: null, // { hard, t, duration, strength }
    wasGrounded: true,
    airVy: 0,
    lunge: 0,
    flip: -1,
    flipDuration: 1,
    flipDir: 1, // 1 = front flip, -1 = back flip
    climbW: 0,
    climbPhase: 0,
    mantle: 0,
    pitch: 0,
  };

  return {
    object: model.root,

    update(dt, { position, velocity, grounded, yaw, sprintSpeed, climbing = false, wallNormal = null, events = [] }) {
      const C = CHARACTER_CONFIG;
      const st = state;
      st.time += dt;
      model.root.position.copy(position);

      // Upper body faces the aim; smooth only the visual turn.
      // While climbing, the body turns to face the wall instead.
      st.climbW = approach(st.climbW, climbing ? 1 : 0, 16, dt);
      const faceYaw = climbing && wallNormal ? Math.atan2(wallNormal.x, wallNormal.z) : yaw;
      st.facing += wrapAngle(faceYaw - st.facing) * Math.min(1, C.turnSpeed * dt);
      model.root.rotation.y = st.facing;

      // Velocity relative to facing.
      const speed = Math.hypot(velocity.x, velocity.z);
      const fwd = -Math.sin(st.facing) * velocity.x - Math.cos(st.facing) * velocity.z;
      const right = Math.cos(st.facing) * velocity.x - Math.sin(st.facing) * velocity.z;

      // Legs point along the movement direction (up to ~65°); running
      // backward plays the cycle in reverse.
      let moveAngle = speed > 0.5 ? Math.atan2(right, fwd) : 0;
      let dir = 1;
      if (Math.abs(moveAngle) > 1.9) {
        moveAngle = wrapAngle(moveAngle - Math.PI);
        dir = -1;
      }
      st.legYaw = approach(st.legYaw, THREE.MathUtils.clamp(-moveAngle, -1.15, 1.15), 14, dt);

      // Takeoff and landing events.
      if (!grounded) st.airVy = velocity.y;
      if (st.wasGrounded && !grounded) {
        st.land = null;
        st.lunge = THREE.MathUtils.clamp((speed - 2) / 6, 0, 1);
        if (velocity.y > C.flipLaunchSpeed) {
          st.flip = 0;
          st.flipDuration = C.flipDuration;
          st.flipDir = 1;
        } else if (velocity.y > 3 && speed >= C.sprintFlipSpeed) {
          st.flip = 0;
          st.flipDuration = C.sprintFlipDuration;
          st.flipDir = 1;
        }
      }
      for (const e of events) {
        if (e === 'wallJump') {
          st.flip = 0;
          st.flipDuration = C.wallJumpFlipDuration;
          st.flipDir = -1;
          st.land = null;
        } else if (e === 'mantle') {
          st.mantle = 1;
          st.flip = -1;
        }
      }
      if (climbing) st.climbPhase += (Math.max(0, velocity.y) / C.climbCycleLength) * Math.PI * 2 * dt;
      st.mantle = Math.max(0, st.mantle - 3 * dt);
      if (!st.wasGrounded && grounded) {
        const impact = -st.airVy;
        const hard = impact >= C.hardLandingSpeed;
        st.land = {
          hard,
          t: 0,
          duration: hard ? C.hardLandingDuration : C.softLandingDuration,
          strength: hard ? 1 : THREE.MathUtils.clamp(impact / 10, 0.3, 1),
        };
        st.flip = -1;
      }
      st.wasGrounded = grounded;

      // State weights.
      st.sprint = approach(st.sprint, THREE.MathUtils.clamp((speed - 8) / (sprintSpeed - 8), 0, 1), 8, dt);
      st.runW = approach(st.runW, grounded ? THREE.MathUtils.clamp(speed / 4, 0, 1) : 0, C.blendSpeed, dt);
      st.airW = approach(st.airW, grounded ? 0 : 1, C.blendSpeed * 1.3, dt);

      if (grounded) {
        const stride = THREE.MathUtils.lerp(C.strideLength, C.sprintStrideLength, st.sprint);
        st.phase += (speed / stride) * Math.PI * 2 * dt * dir;
      }

      // Blend poses.
      const pose = emptyPose();
      const groundW = 1 - st.airW;
      blendInto(pose, idlePose(st.time), groundW * (1 - st.runW));
      blendInto(pose, runPose(st.phase, st.sprint), groundW * st.runW);
      // Air: during a flip, curl into a tuck that opens up at the end.
      const air = airPose(st.airVy, st.lunge);
      if (st.flip >= 0) {
        const tuckW = Math.sin(Math.min(1, st.flip * 1.25) * Math.PI) ** 0.5;
        scalePose(air, 1 - tuckW);
        blendInto(air, tuckPose(), tuckW);
      }
      if (st.mantle > 0) {
        const m = Math.sin(st.mantle * Math.PI) * 0.8; // quick knee tuck over the edge
        scalePose(air, 1 - m);
        blendInto(air, tuckPose(), m);
      }
      if (st.climbW > 0) {
        scalePose(air, 1 - st.climbW);
        blendInto(air, climbPose(st.climbPhase), st.climbW);
      }
      blendInto(pose, air, st.airW);

      // Landing: snap into the pose, hold, then ease out. Running out of a
      // hero landing shortens it so movement never feels stuck.
      if (st.land) {
        const L = st.land;
        L.t += dt / L.duration;
        if (L.t >= 1) st.land = null;
        else {
          const attack = Math.min(1, L.t / 0.08);
          const hold = L.hard ? 0.35 : 0.2;
          const release = L.t < hold ? 1 : 1 - (L.t - hold) / (1 - hold);
          const ease = release * release * (3 - 2 * release);
          const w = attack * ease * L.strength * (L.hard ? 1 - 0.55 * st.runW : 1);
          scalePose(pose, 1 - w);
          blendInto(pose, L.hard ? landHardPose() : landSoftPose(), w);
        }
      }

      // Lower body follows movement direction; upper body keeps facing the aim.
      const yawW = st.runW * groundW;
      pose.hips[1] += st.legYaw * yawW;
      pose.chest[1] -= st.legYaw * yawW * 0.75;
      pose.neck[1] -= st.legYaw * yawW * 0.25;

      // Lean into turns and strafes.
      pose.spine[2] += THREE.MathUtils.clamp(-right / sprintSpeed, -1, 1) * 0.12 * groundW;
      if (fwd < -0.5) pose.spine[0] += 0.45 * st.runW; // stand taller when backpedaling

      // Vertical aim.
      pose.chest[0] += st.pitch * 0.25;
      pose.head[0] += st.pitch * 0.45;

      for (const name of JOINTS) nodes[name].rotation.set(...pose[name]);
      J.hips.position.y = hipsBaseY + pose.height;

      // Front flip on big launches (jump pads).
      if (st.flip >= 0) {
        st.flip += dt / st.flipDuration;
        if (st.flip >= 1) st.flip = -1;
        else {
          const e = st.flip * st.flip * (3 - 2 * st.flip);
          J.hips.rotation.x -= e * Math.PI * 2 * st.flipDir;
          J.hips.position.y += 0.15 * Math.sin(st.flip * Math.PI);
        }
      }
    },

    aim(pitch) {
      state.pitch = pitch;
    },
  };
}
