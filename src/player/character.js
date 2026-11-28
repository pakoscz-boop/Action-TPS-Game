import * as THREE from 'three';
import { TEAM_COLORS } from '../map/buildArena.js';
import { createAnimeModel } from './animeModel.js';

// Player character: the anime model from animeModel.js plus a procedural
// animator. Animation is purely visual. It reads the player's state
// (velocity, grounded, aim) and never moves the player, so physics stays
// the single source of truth for movement.
//
// Poses are built per state (idle, run, air) and blended with smoothed
// weights, then landing, aim and flip layers are added on top.

export const CHARACTER_CONFIG = {
  strideLength: 2.4, // meters per full run cycle (two steps) at jog speed
  sprintStrideLength: 3.3, // longer strides when sprinting
  turnSpeed: 20, // how fast the body turns to face the aim direction (1/s)
  blendSpeed: 12, // how fast poses blend between states (1/s)
  landRecover: 5, // how fast the landing crouch recovers (1/s)
  flipLaunchSpeed: 14, // vertical launch speed (m/s) that triggers a front flip
  flipDuration: 0.75, // seconds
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

// Airborne: tucked rising pose blending into an open falling pose.
function airPose(vy) {
  const rise = emptyPose();
  rise['legL.hip'][0] = 1.25;
  rise['legL.knee'][0] = -1.9;
  rise['legL.ankle'][0] = -0.3;
  rise['legR.hip'][0] = -0.3;
  rise['legR.knee'][0] = -1.0;
  rise['legR.ankle'][0] = -0.4;
  rise['armL.shoulder'] = [-0.6, 0, -0.75];
  rise['armL.elbow'][0] = 0.7;
  rise['armR.shoulder'] = [0.5, 0, 0.55];
  rise['armR.elbow'][0] = 1.3;
  rise.spine[0] = -0.12;
  rise.neck[0] = 0.1;

  const fall = emptyPose();
  fall['legL.hip'] = [0.55, 0, -0.1];
  fall['legL.knee'][0] = -0.6;
  fall['legR.hip'] = [0.1, 0, 0.1];
  fall['legR.knee'][0] = -0.35;
  fall['legL.ankle'][0] = -0.25;
  fall['legR.ankle'][0] = -0.3;
  fall['armL.shoulder'] = [0.25, 0, -1.15];
  fall['armR.shoulder'] = [0.25, 0, 1.15];
  fall['armL.elbow'][0] = 0.35;
  fall['armR.elbow'][0] = 0.35;
  fall.spine[0] = 0.04;

  const out = emptyPose();
  const t = THREE.MathUtils.clamp((vy + 3) / 8, 0, 1); // 1 = rising
  blendInto(out, rise, t);
  blendInto(out, fall, 1 - t);
  return out;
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
    land: 0,
    wasGrounded: true,
    airVy: 0,
    flip: -1,
    pitch: 0,
  };

  return {
    object: model.root,

    update(dt, { position, velocity, grounded, yaw, sprintSpeed }) {
      const C = CHARACTER_CONFIG;
      const st = state;
      st.time += dt;
      model.root.position.copy(position);

      // Upper body faces the aim; smooth only the visual turn.
      st.facing += wrapAngle(yaw - st.facing) * Math.min(1, C.turnSpeed * dt);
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
      if (st.wasGrounded && !grounded && velocity.y > C.flipLaunchSpeed) st.flip = 0;
      if (!st.wasGrounded && grounded) {
        st.land = THREE.MathUtils.clamp(-st.airVy / 16, 0.15, 1);
        st.flip = -1;
      }
      st.wasGrounded = grounded;
      st.land = Math.max(0, st.land - C.landRecover * dt * st.land - 0.5 * dt);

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
      const air = airPose(st.flip >= 0 ? 6 : st.airVy);
      blendInto(pose, air, st.airW);

      // Landing crouch.
      const L = st.land;
      pose.height -= 0.2 * L;
      pose['legL.hip'][0] += 0.7 * L;
      pose['legR.hip'][0] += 0.7 * L;
      pose['legL.knee'][0] -= 1.2 * L;
      pose['legR.knee'][0] -= 1.2 * L;
      pose['legL.ankle'][0] += 0.45 * L;
      pose['legR.ankle'][0] += 0.45 * L;
      pose.spine[0] -= 0.35 * L;
      pose['armL.shoulder'][2] -= 0.4 * L;
      pose['armR.shoulder'][2] += 0.4 * L;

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
        st.flip += dt / C.flipDuration;
        if (st.flip >= 1) st.flip = -1;
        else {
          const e = st.flip * st.flip * (3 - 2 * st.flip);
          J.hips.rotation.x -= e * Math.PI * 2;
          J.hips.position.y += 0.15 * Math.sin(st.flip * Math.PI);
        }
      }
    },

    aim(pitch) {
      state.pitch = pitch;
    },
  };
}
