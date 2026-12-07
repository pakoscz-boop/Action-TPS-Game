import * as THREE from 'three';
import { TEAM_COLORS } from '../map/buildArena.js';
import { createAnimeModel } from './animeModel.js';
import { CoatCloth, Dust, DashTrail } from './effects.js';
import { HandPhysics, HAND_SHAPES, emptyShape, blendShape, lerpShape } from './hands.js';
import {
  JOINTS, emptyPose, blendInto, scalePose, wrapAngle, approach, mirrorPose, sampleClip,
  idlePose, walkPose, jogPose, sprintPose, wallRunPose, airPose, tuckPose, climbPose, landHardPose, landSoftPose,
  VAULT_CLIP, VAULT_STEP_CLIP, MANTLE_CLIP, WALL_KICK_CLIP, JUMP_PUSH_CLIP, DASH_CLIP, BACKDASH_CLIP,
} from './poses.js';

// Player character: the anime model plus a procedural animator. Animation is
// purely visual. It reads the player's state (velocity, grounded, events)
// and never moves the player, so physics stays the source of truth.
//
// Each frame: pick and blend base poses (idle, walk, jog, sprint, air),
// layer one-shot clips on top (vault, mantle, landings, flips), add body
// language from acceleration and turning, then ease every joint toward the
// result so nothing snaps. Secondary motion (coat cloth, hair layers, blinking) and dust
// puffs run last.

export const CHARACTER_CONFIG = {
  // Gaits blend by horizontal speed (m/s).
  walkSpeed: 3.6,
  jogSpeed: 8,
  sprintSpeed: 13,
  walkStride: 1.1, // meters per full gait cycle (two steps): short, quick steps
  jogStride: 2.2, // quick, springy steps in the light advance
  sprintStride: 3.3,
  turnSpeed: 16, // how fast the body turns to face the aim (1/s)
  // How fast each body part eases toward its target pose (1/s). Legs and hips
  // are snappy so feet stay planted; arms, hands and the head are looser, so
  // they drag a little behind the body like real limbs do.
  jointSmoothing: { default: 24, legs: 36, hips: 32, spine: 26, arms: 22, forearms: 18, head: 20 },
  // Inertia springs: arms and head follow through when the body speeds up,
  // stops, turns or lands, then settle with a small overshoot.
  inertia: { frequency: 10, damping: 0.42, fromAccel: 0.02, fromTurn: 0.04, max: 0.35, landingKick: 0.13 },
  noise: 0.018, // tiny always-on drift so the body is never perfectly still
  headStabilize: 0.55, // share of torso sway the neck cancels to keep the eyes level
  blendSpeed: 12, // how fast poses blend between states (1/s)
  leanFromAccel: 0.018, // forward/back lean per m/s² of acceleration
  bankFromTurn: 0.035, // sideways bank per rad/s of turning at full speed
  hardLandingSpeed: 11, // fall speed (m/s) at or above which the hero landing plays
  hardLandingDuration: 0.7,
  softLandingDuration: 0.3,
  flipLaunchSpeed: 14, // jump-pad launches flip
  flipDuration: 0.75,
  sprintFlipSpeed: 11, // jumps at this horizontal speed become a front flip
  sprintFlipDuration: 0.55,
  wallKickDuration: 0.42, // plant on the wall, coil, kick off
  wallKickHold: [0.09, 0.17], // from contact: body shown at the wall until the first time (s), caught up by the second
  jumpPushDuration: 0.42, // crouch, leg drive, knee bounce
  jumpPushHold: [0.07, 0.14], // feet stay on the ground for the push, then the body catches up
  dashClipDuration: 0.4, // load, burst, skim, catch (the burst itself is movement.dash.duration)
  backDashAngle: 2.1, // rad from the aim: dashes further back than this keep facing the aim and hop backward
  wallReach: 0.85, // how far the near arm reaches toward a wall you are airborne beside (0 = off)
  vaultDuration: 0.5, // fallbacks; normally the movement path sets the timing
  traverseRecovery: 1.3, // vault/mantle clip length as a multiple of the path time (the rest is the landing recovery)
  mantleDuration: 0.6,
  climbCycleLength: 1.3,
  // Wall run: the body rolls away from the wall around the hips, so the
  // feet are on the wall and the head is out over the street.
  wallRunTilt: 0.4, // rad (about 23 degrees)
  wallRunStride: 3.0, // m per full stride cycle on the wall
  wallRunBlend: 14, // how fast the body settles into and out of the wall run (1/s)
  blinkEvery: [2.2, 5.5], // seconds between blinks (random in range)
  blinkLength: 0.11,
};

const C = CHARACTER_CONFIG;
const tmpDust = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpG = new THREE.Vector3();
const SLEEVE_AXIS = new THREE.Vector3(0, -1, 0);

// Wide sleeves swing toward gravity: a damped spring on the sleeve pivot
// chasing part of the angle between the forearm and straight down.
function updateSleeve(s, dt) {
  s.node.parent.getWorldQuaternion(tmpQ).invert();
  tmpG.set(0, -1, 0).applyQuaternion(tmpQ); // gravity in forearm space
  const ax = Math.atan2(-tmpG.z, -tmpG.y); // tilt about local X toward gravity
  const az = Math.atan2(tmpG.x, -tmpG.y);
  // Partial and limited, so the sleeve sways without folding into the arm.
  let tx = ax * 0.35;
  let tz = az * 0.35;
  const mag = Math.hypot(tx, tz);
  if (mag > 0.45) {
    tx *= 0.45 / mag;
    tz *= 0.45 / mag;
  }
  const steps = Math.min(8, Math.max(1, Math.ceil(dt * 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.vx += ((tx - s.x) * 260 - s.vx * 14) * h;
    s.vz += ((tz - s.z) * 260 - s.vz * 14) * h;
    s.x += s.vx * h;
    s.z += s.vz * h;
  }
  s.node.rotation.set(s.x, 0, s.z);
}

function gaitWeights(speed) {
  if (speed <= C.walkSpeed) return { walk: 1, jog: 0, sprint: 0 };
  if (speed <= C.jogSpeed) {
    const t = (speed - C.walkSpeed) / (C.jogSpeed - C.walkSpeed);
    return { walk: 1 - t, jog: t, sprint: 0 };
  }
  const t = Math.min(1, (speed - C.jogSpeed) / (C.sprintSpeed - C.jogSpeed));
  return { walk: 0, jog: 1 - t, sprint: t };
}

// Which smoothing rate each joint uses.
function smoothingGroup(name) {
  if (name.startsWith('leg')) return 'legs';
  if (name === 'hips') return 'hips';
  if (name === 'spine' || name === 'chest') return 'spine';
  if (name.endsWith('shoulder')) return 'arms';
  if (name.startsWith('arm')) return 'forearms';
  if (name === 'neck' || name === 'head') return 'head';
  return 'default';
}

// Slow, layered sines: reads as random drift but never jitters.
function drift(t, seed) {
  return Math.sin(t * 0.73 + seed) * 0.5 + Math.sin(t * 1.31 + seed * 2.1) * 0.3 + Math.sin(t * 2.17 + seed * 3.7) * 0.2;
}

// Damped spring step (semi-implicit Euler). s = { x, v }.
function springStep(s, target, omega, zeta, dt) {
  s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * dt;
  s.x += s.v * dt;
}

function strideFor(w) {
  return w.walk * C.walkStride + w.jog * C.jogStride + w.sprint * C.sprintStride;
}

export function createCharacter(team = 'blue') {
  const teamColor = TEAM_COLORS[team];
  const model = createAnimeModel(teamColor);
  const J = model.joints;
  const nodes = {};
  for (const name of JOINTS) {
    const [a, b] = name.split('.');
    nodes[name] = b ? J[a][b] : J[a];
  }
  const hipsBaseY = J.hips.position.y;

  const hands = [new HandPhysics(J.armL.hand, -1, J.armL.wrist), new HandPhysics(J.armR.hand, 1, J.armR.wrist)];

  // Hair layer springs: stiffness k, damping c, response gain; sign flips
  // for strands that sit above their pivot (the ahoge).
  const HG = J.hairGroups;
  const hairLayers = [
    { node: HG.crown, k: 220, c: 16, gain: 0.35, sign: -1 },
    { node: HG.bangs, k: 170, c: 12, gain: 0.8, sign: -1 },
    { node: HG.sideL, k: 120, c: 9, gain: 1.0, sign: -1 },
    { node: HG.sideR, k: 115, c: 9, gain: 1.0, sign: -1 },
    { node: HG.back, k: 90, c: 8, gain: 1.25, sign: -1 },
    { node: HG.ahoge, k: 70, c: 3.5, gain: 1.6, sign: 1 },
  ].map((L) => ({ ...L, x: new THREE.Vector2(), v: new THREE.Vector2() }));

  const sleeves = [J.armL.sleeve, J.armR.sleeve].map((node) => ({ node, x: 0, z: 0, vx: 0, vz: 0 }));

  const effects = new THREE.Group();
  const coat = new CoatCloth(J.coatAnchor, [J.legL, J.legR], model.mats.coat);
  const dust = new Dust();
  const trail = new DashTrail(teamColor);
  effects.add(coat.mesh, dust.group, trail.mesh);

  const smoothed = emptyPose(); // what is actually shown
  const smoothingRate = Object.fromEntries(JOINTS.map((n) => [n, C.jointSmoothing[smoothingGroup(n)]]));
  const st = {
    time: 0,
    facing: 0,
    yawRate: 0,
    phase: 0,
    moveW: 0,
    airW: 0,
    legYaw: 0,
    fwdSpeed: 0,
    rightSpeed: 0,
    accF: 0,
    accR: 0,
    land: null, // { hard, t, duration, strength }
    clip: null, // { keys, t, duration, mirror }
    vaultSide: 1,
    wasGrounded: true,
    airVy: 0,
    lunge: 0,
    flip: -1,
    flipDuration: 1,
    flipDir: 1,
    climbW: 0,
    climbPhase: 0,
    pitch: 0,
    hair: new THREE.Vector2(),
    hairVel: new THREE.Vector2(),
    blinkIn: 3,
    blinkLeft: 0,
    groundPos: new THREE.Vector3(), // where the feet last stood
    wallReach: 0, // 0..1 near arm reaching to a wall beside you
    wallSide: 1,
    wallRunW: 0, // 0..1 blend into the wall run
    wallRunSide: 1, // +1: wall on the right
    wallRunPhase: 0,
    trailFor: 0, // s left emitting the dash trail
    wallHold: null, // { anchor, t, times } while the body is held at a wall or the ground for a push
    inF: { x: 0, v: 0 }, // forward/back follow-through
    inR: { x: 0, v: 0 }, // sideways follow-through (strafing, turning)
    inU: { x: 0, v: 0 }, // vertical follow-through (landings, take-offs)
  };

  return {
    object: model.root,
    joints: J, // for debugging and tools
    mats: model.mats,
    effects, // world-space extras (coat cloth, dust); add to the scene

    update(dt, { position, velocity, grounded, yaw, climbing = false, wallNormal = null, launch = null, events = [], dashing = false, dashDir = null, nearWall = null, traverse = null, wallRun = null }) {
      st.time += dt;
      model.root.position.copy(position);
      // Wall kick: keep the body at the wall for the plant, then let it
      // spring out to where the physics already is.
      if (st.wallHold) {
        const H = st.wallHold;
        H.t += dt;
        const [hold, release] = H.times;
        if (H.t >= release) st.wallHold = null;
        else {
          const u = H.t <= hold ? 0 : (H.t - hold) / (release - hold);
          model.root.position.lerpVectors(H.anchor, position, u * u * (3 - 2 * u));
        }
      }

      // Facing: the aim, except while climbing or mid-parkour (face the obstacle).
      st.climbW = approach(st.climbW, climbing ? 1 : 0, 16, dt);
      const faceWall = (climbing || (st.clip && (st.clip.faceUntil === undefined || st.clip.t < st.clip.faceUntil))) && wallNormal;
      // After a wall kick's contact, the body turns into the real launch direction.
      const faceLaunch = !faceWall && st.clip && st.clip.launchYaw !== undefined;
      const faceYaw = wallRun ? Math.atan2(-wallRun.dir.x, -wallRun.dir.z) : faceWall ? Math.atan2(wallNormal.x, wallNormal.z) : faceLaunch ? st.clip.launchYaw : yaw;
      const prevFacing = st.facing;
      st.facing += wrapAngle(faceYaw - st.facing) * Math.min(1, C.turnSpeed * dt);
      st.yawRate = approach(st.yawRate, wrapAngle(st.facing - prevFacing) / Math.max(dt, 1e-4), 10, dt);
      model.root.rotation.y = st.facing;

      // Velocity relative to facing, and smoothed acceleration for body lean.
      const speed = Math.hypot(velocity.x, velocity.z);
      const fwd = -Math.sin(st.facing) * velocity.x - Math.cos(st.facing) * velocity.z;
      const right = Math.cos(st.facing) * velocity.x - Math.sin(st.facing) * velocity.z;
      if (dt > 0) {
        st.accF = approach(st.accF, (fwd - st.fwdSpeed) / dt, 8, dt);
        st.accR = approach(st.accR, (right - st.rightSpeed) / dt, 8, dt);
      }
      st.fwdSpeed = fwd;
      st.rightSpeed = right;

      // Legs point along the movement direction; backward plays in reverse.
      let moveAngle = speed > 0.5 ? Math.atan2(right, fwd) : 0;
      let dir = 1;
      if (Math.abs(moveAngle) > 1.9) {
        moveAngle = wrapAngle(moveAngle - Math.PI);
        dir = -1;
      }
      st.legYaw = approach(st.legYaw, THREE.MathUtils.clamp(-moveAngle, -1.15, 1.15), 12, dt);

      // One-shot events from the movement controller.
      if (!grounded) st.airVy = velocity.y;
      for (const e of events) {
        if (e === 'vault' || e === 'mantle') {
          st.vaultSide = -st.vaultSide;
          // Timed to the movement controller's path: the clip spans the
          // traversal plus a short recovery after it.
          const pathTime = traverse ? traverse.duration : e === 'vault' ? C.vaultDuration : C.mantleDuration;
          st.clip = {
            keys: e === 'mantle' ? MANTLE_CLIP : traverse && traverse.style === 'slow' ? VAULT_STEP_CLIP : VAULT_CLIP,
            t: 0,
            duration: pathTime * (traverse && traverse.style === 'slow' ? 1.15 : C.traverseRecovery),
            mirror: e === 'vault' && st.vaultSide < 0,
            snap: true,
          };
          st.wallHold = null;
          st.flip = -1;
          st.land = null;
          dust.emit(position, 6, 1.6, 0.5, 0.3);
        } else if (e === 'wallContact') {
          // Contact moment: snap to face the wall and plant a foot on it.
          st.vaultSide = -st.vaultSide; // alternate the kicking leg
          st.clip = { keys: WALL_KICK_CLIP, t: 0, duration: C.wallKickDuration, mirror: st.vaultSide < 0, faceUntil: 0.3, snap: true };
          st.flip = -1;
          st.land = null;
          st.lunge = 0.6;
          if (wallNormal) st.facing = Math.atan2(wallNormal.x, wallNormal.z);
          st.wallHold = { anchor: position.clone(), t: 0, times: C.wallKickHold };
          if (wallNormal) dust.emit(tmpDust.copy(position).addScaledVector(wallNormal, -0.35).setY(position.y + 0.6), 6, 1.2, 0.4, 0.2);
        } else if (e === 'dash' && dashDir) {
          // Face the dash for forward and side dashes; hop back for back dashes.
          const dashYaw = Math.atan2(-dashDir.x, -dashDir.z);
          const back = Math.abs(wrapAngle(dashYaw - yaw)) > C.backDashAngle;
          st.vaultSide = -st.vaultSide;
          st.clip = back
            ? { keys: BACKDASH_CLIP, t: 0, duration: C.dashClipDuration, mirror: st.vaultSide < 0, faceUntil: 0, snap: true }
            : { keys: DASH_CLIP, t: 0, duration: C.dashClipDuration, mirror: st.vaultSide < 0, faceUntil: 0, launchYaw: dashYaw, snap: true };
          if (!back) st.facing += wrapAngle(dashYaw - st.facing) * 0.7; // most of the turn happens on the first frame
          st.flip = -1;
          st.land = null;
          st.wallHold = null;
          st.inF.v -= 1.2; // the body is thrown into the burst; arms and head lag
          st.trailFor = 0.05;
          if (grounded) dust.emit(position, 6, 2.2, 0.45, 0.15);
        } else if (e === 'wallRunStart' && wallRun) {
          // Feet hit the wall: drop any take-off clip and run.
          st.clip = null;
          st.flip = -1;
          st.land = null;
          st.wallHold = null;
          st.wallRunSide = wallRun.side;
          st.wallRunPhase = 0;
          st.facing += wrapAngle(Math.atan2(-wallRun.dir.x, -wallRun.dir.z) - st.facing) * 0.6;
          dust.emit(tmpDust.copy(position).addScaledVector(wallRun.normal, -0.4).setY(position.y + 0.3), 6, 1.3, 0.4, 0.2);
        } else if (e === 'wallRunJump') {
          // Spring off the wall: a ninja leap out over the street.
          st.lunge = 1;
          st.inU.v -= 0.5;
          if (wallNormal) dust.emit(tmpDust.copy(position).addScaledVector(wallNormal, -0.4).setY(position.y + 0.3), 5, 1.2, 0.35, 0.2);
        } else if (e === 'wallJump' && st.clip && st.clip.keys === WALL_KICK_CLIP && launch) {
          // The kick fired: turn toward where the impulse actually sends the body.
          st.clip.launchYaw = Math.atan2(-launch.x, -launch.z);
        }
      }
      if (st.wasGrounded && !grounded && !st.clip && !dashing) {
        st.lunge = THREE.MathUtils.clamp((speed - 2) / 6, 0, 1);
        st.inU.v -= 0.6; // arms dip as the body springs up
        if (velocity.y > C.flipLaunchSpeed) {
          st.flip = 0;
          st.flipDuration = C.flipDuration;
          st.flipDir = 1;
        } else if (velocity.y > 3 && speed >= C.sprintFlipSpeed) {
          st.flip = 0;
          st.flipDuration = C.sprintFlipDuration;
          st.flipDir = 1;
        } else if (events.includes('jump') && velocity.y > 3) {
          // Leg-powered take-off: feet stay planted for the push.
          st.vaultSide = -st.vaultSide; // alternate the lead knee
          st.clip = { keys: JUMP_PUSH_CLIP, t: 0, duration: C.jumpPushDuration, mirror: st.vaultSide < 0, faceUntil: 0, snap: true };
          st.wallHold = { anchor: st.groundPos.clone(), t: 0, times: C.jumpPushHold };
          dust.emit(position, 5, 1.2, 0.4, 0.2);
        }
      }
      if (!st.wasGrounded && grounded) {
        const impact = -st.airVy;
        const hard = impact >= C.hardLandingSpeed && !st.clip && !dashing;
        if (!st.clip || hard) {
          st.land = {
            hard,
            t: 0,
            duration: hard ? C.hardLandingDuration : C.softLandingDuration,
            strength: hard ? 1 : THREE.MathUtils.clamp(impact / 10, 0.25, 1),
          };
        }
        st.flip = -1;
        st.inU.v += Math.min(impact, 20) * C.inertia.landingKick * (st.clip ? 0.4 : 1);
        dust.emit(position, hard ? 14 : 7, hard ? 3.2 : 1.6, hard ? 0.9 : 0.5);
      }
      st.wasGrounded = grounded;
      if (grounded) st.groundPos.copy(position);

      // State weights.
      st.moveW = approach(st.moveW, grounded ? THREE.MathUtils.clamp(speed / 1.2, 0, 1) : 0, C.blendSpeed, dt);
      st.airW = approach(st.airW, grounded ? 0 : 1, C.blendSpeed * 1.3, dt);
      const gait = gaitWeights(speed);
      if (grounded) {
        const before = Math.floor(st.phase / Math.PI);
        st.phase += (speed / strideFor(gait)) * Math.PI * 2 * dt * dir;
        // A footfall every half cycle: kick up a little dust when running hard.
        if (Math.floor(st.phase / Math.PI) !== before && speed > C.jogSpeed + 1) {
          dust.emit(position, 2, 0.8, 0.35, 0.25);
        }
      }
      st.wallRunW = approach(st.wallRunW, wallRun ? 1 : 0, C.wallRunBlend, dt);
      if (wallRun) {
        const before = Math.floor(st.wallRunPhase / Math.PI);
        st.wallRunPhase += (speed / C.wallRunStride) * Math.PI * 2 * dt;
        // A footfall on the wall every half cycle: a puff of dust off it.
        if (Math.floor(st.wallRunPhase / Math.PI) !== before) {
          dust.emit(tmpDust.copy(position).addScaledVector(wallRun.normal, -0.4).setY(position.y + 0.15), 2, 0.7, 0.3, 0.2);
        }
      }
      if (climbing) st.climbPhase += (Math.max(0, velocity.y) / C.climbCycleLength) * Math.PI * 2 * dt;

      // Base pose.
      const pose = emptyPose();
      const groundW = 1 - st.airW;
      blendInto(pose, idlePose(st.time), groundW * (1 - st.moveW));
      const loco = emptyPose();
      if (gait.walk > 0) blendInto(loco, walkPose(st.phase), gait.walk);
      if (gait.jog > 0) blendInto(loco, jogPose(st.phase), gait.jog);
      if (gait.sprint > 0) blendInto(loco, sprintPose(st.phase, 1), gait.sprint);
      blendInto(pose, loco, groundW * st.moveW);

      const air = airPose(st.airVy, st.lunge);
      let tuckW = 0;
      if (st.flip >= 0) {
        tuckW = Math.sin(Math.min(1, st.flip * 1.25) * Math.PI) ** 0.5;
        scalePose(air, 1 - tuckW);
        blendInto(air, tuckPose(), tuckW);
      }
      if (st.climbW > 0.001) {
        scalePose(air, 1 - st.climbW);
        blendInto(air, climbPose(st.climbPhase), st.climbW);
      }
      blendInto(pose, air, st.airW);
      if (st.wallRunW > 0.001) {
        let wr = wallRunPose(st.wallRunPhase);
        if (st.wallRunSide < 0) wr = mirrorPose(wr);
        scalePose(pose, 1 - st.wallRunW);
        blendInto(pose, wr, st.wallRunW);
      }

      // Body language: lower body follows movement, upper body keeps the aim.
      const yawW = st.moveW * groundW;
      pose.hips[1] += st.legYaw * yawW;
      pose.chest[1] -= st.legYaw * yawW * 0.75;
      pose.neck[1] -= st.legYaw * yawW * 0.25;
      // Lean into acceleration, rock back when stopping, bank into turns.
      const speedFactor = Math.min(1, speed / C.jogSpeed);
      pose.spine[0] += THREE.MathUtils.clamp(-st.accF * C.leanFromAccel, -0.3, 0.22) * groundW;
      pose.spine[2] += THREE.MathUtils.clamp(-st.accR * C.leanFromAccel * 0.7 + st.yawRate * C.bankFromTurn * speedFactor, -0.25, 0.25) * groundW;
      if (fwd < -0.5) pose.spine[0] += 0.4 * yawW * gait.sprint + 0.1 * yawW; // stand taller backpedaling
      // Arms swing out a little when strafing.
      const strafe = THREE.MathUtils.clamp(Math.abs(right) / C.jogSpeed, 0, 1) * yawW;
      pose['armL.shoulder'][2] -= 0.15 * strafe;
      pose['armR.shoulder'][2] += 0.15 * strafe;

      // Keep the head steady: the neck cancels part of the torso's side-to-side
      // roll and twist from the gait, so the eyes stay level.
      const hs = C.headStabilize * groundW * st.moveW;
      pose.neck[2] -= (pose.hips[2] + pose.spine[2] + pose.chest[2]) * hs;
      // (The leg-yaw offsets above already sum to zero, so this only removes gait twist.)
      pose.neck[1] -= (pose.hips[1] + pose.spine[1] + pose.chest[1] + pose.neck[1]) * hs * 0.5;

      // Follow-through. Springs chase the body's acceleration and overshoot a
      // little, so arms swing on after a stop, drag on a start, trail through
      // turns, and flare out on impact.
      const I = C.inertia;
      const inSteps = Math.min(8, Math.ceil(dt / (1 / 120)));
      const fTarget = THREE.MathUtils.clamp(st.accF * I.fromAccel, -I.max, I.max) * groundW;
      const rTarget = THREE.MathUtils.clamp(st.accR * I.fromAccel - st.yawRate * I.fromTurn * speedFactor, -I.max, I.max) * groundW;
      for (let i = 0; i < inSteps; i++) {
        const h = dt / inSteps;
        springStep(st.inF, fTarget, I.frequency, I.damping, h);
        springStep(st.inR, rTarget, I.frequency, I.damping, h);
        springStep(st.inU, 0, I.frequency * 0.9, I.damping * 0.8, h);
      }
      const If = st.inF.x;
      const Ir = st.inR.x;
      const Iu = THREE.MathUtils.clamp(st.inU.x, -0.4, 0.5);
      pose['armL.shoulder'][0] -= If * 1.4;
      pose['armR.shoulder'][0] -= If * 1.3;
      pose['armL.elbow'][0] += Math.max(0, -If) * 0.8; // forearms swing up on a stop
      pose['armR.elbow'][0] += Math.max(0, -If) * 0.8;
      pose.neck[0] += If * 0.5;
      pose.head[0] += If * 0.25;
      pose['armL.shoulder'][2] -= Ir * 0.8 + Iu * 0.6;
      pose['armR.shoulder'][2] -= Ir * 0.8 - Iu * 0.6;
      pose['armL.elbow'][0] += Iu * 0.5;
      pose['armR.elbow'][0] += Iu * 0.5;
      pose.neck[2] += Ir * 0.25;
      pose.neck[0] -= Iu * 0.45;
      pose.spine[0] -= Iu * 0.25;

      // Subtle drift so the body is never mathematically still or symmetric.
      const n = C.noise * (1 - 0.5 * st.moveW) * (0.4 + 0.6 * groundW);
      const tt = st.time;
      pose.neck[0] += drift(tt, 1.3) * n;
      pose.neck[1] += drift(tt * 0.8, 4.1) * n * 1.6;
      pose.head[2] += drift(tt * 0.9, 7.7) * n * 0.8;
      pose.spine[2] += drift(tt * 0.6, 2.9) * n * 0.6;
      pose.chest[1] += drift(tt * 0.7, 5.3) * n * 0.8;
      pose['armL.shoulder'][0] += drift(tt * 1.1, 9.2) * n;
      pose['armR.shoulder'][0] += drift(tt * 1.05, 3.4) * n;
      pose['armL.elbow'][0] += drift(tt * 1.2, 6.6) * n * 1.5;
      pose['armR.elbow'][0] += drift(tt * 1.15, 8.8) * n * 1.5;

      // Landing.
      let landW = 0;
      if (st.land) {
        const L = st.land;
        L.t += dt / L.duration;
        if (L.t >= 1) st.land = null;
        else {
          const attack = Math.min(1, L.t / 0.08);
          const hold = L.hard ? 0.35 : 0.2;
          const release = L.t < hold ? 1 : 1 - (L.t - hold) / (1 - hold);
          const w = attack * release * release * (3 - 2 * release) * L.strength * (L.hard ? 1 - 0.55 * st.moveW : 1);
          scalePose(pose, 1 - w);
          blendInto(pose, L.hard ? landHardPose() : landSoftPose(), w);
          landW = L.hard ? w : -w;
        }
      }

      // Parkour clips (vault, mantle) override most of the body.
      let clipW = 0;
      if (st.clip) {
        const K = st.clip;
        K.t += dt / K.duration;
        if (K.t >= 1) st.clip = null;
        else {
          let clipPose = sampleClip(K.keys, K.t);
          if (K.mirror) clipPose = mirrorPose(clipPose);
          const w = (K.snap ? 1 : Math.min(1, K.t / 0.08)) * (K.t < 0.72 ? 1 : 1 - (K.t - 0.72) / 0.28);
          scalePose(pose, 1 - w);
          blendInto(pose, clipPose, w);
          clipW = w;
        }
      }

      // Vertical aim.
      // Wall contact: airborne next to a wall, the near arm reaches out to
      // touch it (and the head glances at it), so the player reads that a
      // kick is available.
      let reachTarget = 0;
      if (nearWall && !grounded && !climbing && !wallRun && C.wallReach > 0) {
        const n = nearWall.normal;
        const sideDot = Math.cos(st.facing) * n.x - Math.sin(st.facing) * n.z; // >0: wall on the left
        st.wallSide = sideDot > 0 ? -1 : 1;
        reachTarget = Math.min(1, Math.abs(sideDot) * 1.4) * (1 - clipW);
      }
      st.wallReach = approach(st.wallReach, reachTarget, 14, dt);
      if (st.wallReach > 0.01) {
        const r = st.wallReach * C.wallReach;
        const arm = st.wallSide < 0 ? 'armL' : 'armR';
        pose[arm + '.shoulder'][0] = pose[arm + '.shoulder'][0] * (1 - r) + 0.35 * r;
        pose[arm + '.shoulder'][2] = pose[arm + '.shoulder'][2] * (1 - r) + st.wallSide * 1.35 * r;
        pose[arm + '.elbow'][0] = pose[arm + '.elbow'][0] * (1 - r) + 0.25 * r;
        pose[arm + '.wrist'][2] = (pose[arm + '.wrist'][2] || 0) * (1 - r) - st.wallSide * 0.9 * r;
        pose.spine[2] += st.wallSide * 0.12 * r; // lean toward the wall
        pose.neck[1] -= st.wallSide * 0.35 * r;
      }

      pose.chest[0] += st.pitch * 0.25;
      pose.head[0] += st.pitch * 0.45;

      // Ease every joint toward the target so transitions never snap.
      // During a parkour clip everything tracks tightly so hands land on cover.
      const clipTight = st.clip ? (st.clip.snap && st.clip.t < 0.3 ? 3 : 1.6) : 1;
      for (const name of JOINTS) {
        const k = 1 - Math.exp(-smoothingRate[name] * clipTight * dt);
        const s = smoothed[name];
        const t = pose[name];
        for (let i = 0; i < 3; i++) s[i] += (t[i] - s[i]) * k;
        nodes[name].rotation.set(s[0], s[1], s[2]);
      }
      smoothed.height += (pose.height - smoothed.height) * (1 - Math.exp(-C.jointSmoothing.hips * dt));
      J.hips.position.y = hipsBaseY + smoothed.height;

      // Wall run: roll the whole body away from the wall around the hips.
      if (st.wallRunW > 0.001) J.hips.rotation.z += st.wallRunSide * C.wallRunTilt * st.wallRunW;

      // Flips rotate the whole body around the hips.
      if (st.flip >= 0) {
        st.flip += dt / st.flipDuration;
        if (st.flip >= 1) st.flip = -1;
        else {
          const e = st.flip * st.flip * (3 - 2 * st.flip);
          J.hips.rotation.x -= e * Math.PI * 2 * st.flipDir;
          J.hips.position.y += 0.15 * Math.sin(st.flip * Math.PI);
        }
      }

      // Hands: pick a shape from what the body is doing; the finger physics
      // adds the motion (trailing, flicking, drooping, bouncing).
      const hs0 = emptyShape();
      blendShape(hs0, HAND_SHAPES.relaxed, groundW * (1 - st.moveW));
      blendShape(hs0, HAND_SHAPES.relaxed, groundW * st.moveW * (gait.walk + gait.jog)); // loose, open hands swinging freely
      blendShape(hs0, HAND_SHAPES.blade, groundW * st.moveW * gait.sprint);
      blendShape(hs0, HAND_SHAPES.open, st.airW);
      lerpShape(hs0, HAND_SHAPES.tuck, tuckW * st.airW);
      lerpShape(hs0, HAND_SHAPES.grip, st.climbW);
      lerpShape(hs0, HAND_SHAPES.open, st.wallRunW * 0.7);
      if (landW > 0) lerpShape(hs0, HAND_SHAPES.open, landW); // hand slapped on the ground
      else if (landW < 0) lerpShape(hs0, HAND_SHAPES.relaxed, -landW * 0.5);
      lerpShape(hs0, HAND_SHAPES.open, clipW);
      if (st.clip && (st.clip.keys === DASH_CLIP || st.clip.keys === BACKDASH_CLIP)) lerpShape(hs0, HAND_SHAPES.blade, clipW);

      // Hair: a spring that trails behind movement and bounces with the body.
      const hairTarget = THREE.MathUtils.clamp(fwd * 0.018 - st.accF * 0.004 + (grounded ? 0 : -velocity.y * 0.012), -0.25, 0.4);
      const hairSide = THREE.MathUtils.clamp(-right * 0.012 + st.yawRate * 0.03, -0.25, 0.25);
      const hairSteps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < hairSteps; i++) {
        const h = dt / hairSteps;
        st.hairVel.x += ((hairTarget - st.hair.x) * 140 - st.hairVel.x * 11) * h;
        st.hairVel.y += ((hairSide - st.hair.y) * 140 - st.hairVel.y * 11) * h;
        st.hair.addScaledVector(st.hairVel, h);
      }
      J.hair.rotation.set(st.hair.x * 0.35, 0, st.hair.y * 0.35);
      // Each hair layer sways on its own spring: looser and later the longer
      // it is, so the strands overlap instead of moving as one helmet.
      for (const L of hairLayers) {
        for (let i = 0; i < hairSteps; i++) {
          const h = dt / hairSteps;
          L.v.x += ((hairTarget * L.gain * L.sign - L.x.x) * L.k - L.v.x * L.c) * h;
          L.v.y += ((hairSide * L.gain * L.sign - L.x.y) * L.k - L.v.y * L.c) * h;
          L.x.addScaledVector(L.v, h);
        }
        L.node.rotation.set(L.x.x, 0, L.x.y);
      }

      // Blinking.
      st.blinkIn -= dt;
      if (st.blinkIn <= 0) {
        st.blinkLeft = C.blinkLength;
        st.blinkIn = THREE.MathUtils.randFloat(C.blinkEvery[0], C.blinkEvery[1]);
      }
      st.blinkLeft -= dt;
      J.face.material.map = st.blinkLeft > 0 ? J.faceTextures.closed : J.faceTextures.open;

      model.root.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        // The hands are never perfectly in sync.
        const shape = { curl: hs0.curl + (i ? 0.03 : -0.02), spread: hs0.spread, thumb: hs0.thumb };
        hands[i].update(dt, shape);
      }
      for (const s of sleeves) {
        updateSleeve(s, dt);
        s.node.updateMatrixWorld(true);
      }
      coat.update(dt);
      dust.update(dt);
      if (dashing) st.trailFor = 0.05;
      st.trailFor = Math.max(0, st.trailFor - dt);
      trail.update(dt, st.trailFor > 0, model.root.position);
    },

    aim(pitch) {
      st.pitch = pitch;
    },
  };
}
