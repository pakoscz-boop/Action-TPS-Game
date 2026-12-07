import * as THREE from 'three';
import { MOVEMENT_CONFIG } from './movementConfig.js';

// Central movement controller: owns the player's position, velocity and
// movement state, and is the only code that moves the player. It runs on a
// fixed timestep (driven by the caller), so results don't depend on frame
// rate. Animation and camera only read its state.
//
// States: grounded, airborne, wall kick contact, climbing (switched off in
// the config), plus one-shot events (jump, wallContact, wallJump, vault,
// mantle, land) the animator reacts to.

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

export class MovementController {
  constructor(arena, config = MOVEMENT_CONFIG) {
    this.arena = arena;
    this.config = config;
    this.position = new THREE.Vector3(); // feet
    this.velocity = new THREE.Vector3();
    this.grounded = false;
    this.climbing = false;
    this.wallNormal = new THREE.Vector3(); // valid while climbing and right after a wall jump
    this.climbTime = 0; // seconds used on the current wall
    this.lastWall = null; // the collider last climbed or kicked off
    this.regrab = 0;
    this.events = []; // drained by the caller each frame
    // Wall kick state.
    this.kickBuffer = 0; // s left on a buffered airborne jump press
    this.kickCooldown = 0;
    this.kickAirControl = 0; // s left of boosted air steering
    this.kickPending = null; // { wall, incoming } during the contact moment
    this.kickTimer = 0;
    this.recentWall = null; // last kickable surface seen, for contactGrace
    this.recentWallAge = Infinity;
    this.kickedWalls = new Map(); // collider -> s until it can be kicked again
    this.traverse = null; // active vault/mantle: { type, u, duration, ... }
    this.parkourBuffer = 0; // s left on a jump press that can still start a vault/mantle
    this.launch = new THREE.Vector3(); // horizontal launch direction of the last kick
    // Dash state.
    this.dashTime = 0; // s left in the current dash (0 = not dashing)
    this.dashCooldown = 0;
    this.airDashes = config.dash.airDashes;
    this.dashDir = new THREE.Vector3(0, 0, -1);
    // Wall run state: null, or { normal, dir, side, t, plane, entrySpeed }.
    this.wallRun = null;
    this.ranPlanes = new Set(); // walls run since the last landing
    this.wallRunRearm = false; // after a run, jump must be let go before the next one
    this.ray = new THREE.Raycaster();
    this.down = new THREE.Vector3(0, -1, 0);
  }

  reset(position) {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.climbing = false;
    this.climbTime = 0;
    this.lastWall = null;
    this.regrab = 0;
    this.kickBuffer = 0;
    this.kickCooldown = 0;
    this.kickAirControl = 0;
    this.kickPending = null;
    this.recentWall = null;
    this.recentWallAge = Infinity;
    this.kickedWalls.clear();
    this.traverse = null;
    this.parkourBuffer = 0;
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.airDashes = this.config.dash.airDashes;
    this.wallRun = null;
    this.ranPlanes.clear();
    this.wallRunRearm = false;
  }

  get dashing() {
    return this.dashTime > 0;
  }

  // Dash: direction is the input, or facing (dir) with no input.
  tryDash(input) {
    const D = this.config.dash;
    if (this.dashCooldown > 0 || this.kickPending || this.climbing) return;
    if (!this.grounded && this.airDashes <= 0) return;
    const dir = input.wish.lengthSq() > 0 ? input.wish : input.facing;
    if (!dir || dir.lengthSq() === 0) return;
    this.dashDir.set(dir.x, 0, dir.z).normalize();
    this.dashTime = D.duration;
    this.dashCooldown = D.cooldown;
    if (!this.grounded) {
      this.airDashes--;
      this.velocity.y = Math.max(this.velocity.y, D.airLift);
    }
    this.kickAirControl = 0;
    this.events.push('dash');
  }

  dashStep(dt, input) {
    const D = this.config.dash;
    this.dashTime = Math.max(0, this.dashTime - dt);
    // Snap to dash speed in the dash direction (a burst, no ramp-up).
    this.velocity.x = this.dashDir.x * D.speed;
    this.velocity.z = this.dashDir.z * D.speed;
    if (this.grounded) this.velocity.y -= this.config.air.gravity * dt; // keeps ground contact on ramps
    else this.velocity.y = Math.max(0, this.velocity.y - 30 * dt); // short hang: lift fades, no fall
    if (D.jumpCancel && this.grounded && input.jumpPressed) {
      this.dashTime = 0;
      this.velocity.y = this.config.air.jumpSpeed;
      this.grounded = false;
      this.kickBuffer = 0;
      this.events.push('jump');
    }
    if (this.dashTime === 0) {
      // Exit keeping momentum: the dash direction at exitSpeed.
      this.velocity.x = this.dashDir.x * D.exitSpeed;
      this.velocity.z = this.dashDir.z * D.exitSpeed;
      if (input.jumpPressed === false && !this.grounded) this.velocity.y = Math.min(this.velocity.y, 0.5);
    }
  }

  // input: { wish: unit Vector3 in world space (or zero), facing (unit Vector3),
  //          sprint, walk, jumpHeld, jumpPressed, dashPressed }
  step(dt, input) {
    const C = this.config;
    this.regrab = Math.max(0, this.regrab - dt);
    this.tickKickTimers(dt, input);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.grounded) this.airDashes = C.dash.airDashes;
    if (input.jumpPressed) this.parkourBuffer = C.parkour.inputBuffer;
    else this.parkourBuffer = Math.max(0, this.parkourBuffer - dt);

    // Vault or mantle in progress: the body follows its path, nothing else runs.
    if (this.traverse) {
      this.traverseStep(dt);
      return;
    }
    if (!input.jumpHeld) this.wallRunRearm = false;
    if (input.dashPressed && this.wallRun) this.endWallRun('drop');
    if (input.dashPressed) this.tryDash(input);

    if (this.dashTime > 0) {
      this.dashStep(dt, input);
      // A wall kick still works mid-dash (dash into a wall, then jump).
      if (!this.grounded) {
        const kickWall = this.findKickWall();
        if (kickWall && this.kickBuffer > 0 && this.kickCooldown <= 0) {
          this.dashTime = 0;
          this.velocity.x = this.dashDir.x * C.dash.speed;
          this.velocity.z = this.dashDir.z * C.dash.speed;
          this.beginKick(kickWall);
        }
      }
      this.integrate(dt);
      return;
    }

    // Contact moment of a wall kick: pinned to the wall, then launch.
    if (this.kickPending) {
      this.kickTimer -= dt;
      if (this.kickTimer <= 0) this.performKick();
      else this.velocity.set(0, 0, 0);
      this.integrate(dt);
      return;
    }

    // Wall run in progress.
    if (this.wallRun) {
      this.wallRunStep(dt, input);
      return;
    }

    const wall = this.findWall();
    const into = wall ? -input.wish.dot(wall.normal) : 0; // 1 = pushing straight into the wall
    const facingWall = into >= Math.cos(THREE.MathUtils.degToRad(C.wall.maxAngle));
    const reach = wall ? wall.top - this.position.y : 0;
    const P = C.parkour;

    if (this.climbing) {
      if (!C.climb.enabled || !wall || wall.collider !== this.lastWall) this.stopClimb();
      else if (input.jumpPressed) this.beginKick(wall);
      else if (!facingWall) this.stopClimb();
      else if (reach <= P.mantleReach) this.startTraverse('mantle', this.findLedge(input.wish, true) ?? wall, input);
      else this.climbStep(dt, wall, input);
    }

    if (!this.climbing) {
      const startedGrounded = this.grounded;
      // Vault / mantle: only on a (buffered) jump press with an obstacle or
      // ledge in front. Without the press you just run into it.
      if (this.parkourBuffer > 0 && this.regrab <= 0) {
        const result = this.tryParkour(input);
        if (result === true) {
          this.parkourBuffer = 0;
          this.kickBuffer = 0;
          this.traverseStep(dt);
          return;
        }
        if (result === 'approach') {
          // Pressed a little early while running at it: keep running (no
          // jump) and vault from the plant distance, like a real vault.
          this.parkourBuffer = Math.max(this.parkourBuffer, 2 * dt);
          input = { ...input, jumpPressed: false, jumpHeld: false };
        }
      }
      this.moveStep(dt, input);
      // Wall kick: a buffered airborne jump press near any kickable surface.
      if (!startedGrounded && !this.grounded) {
        const kickWall = this.findKickWall(); // also tracks the last wall for contactGrace
        if (kickWall && this.kickBuffer > 0 && this.kickCooldown <= 0) {
          this.beginKick(kickWall);
          this.integrate(dt);
          return;
        }
        // Wall run: jump held from before the contact, moving along the wall.
        if (input.jumpHeld && this.kickBuffer <= 0 && this.tryWallRun()) {
          this.integrate(dt);
          this.hugWall();
          return;
        }
      }
      if (!startedGrounded && !this.grounded && wall && this.regrab <= 0) {
        if (C.climb.enabled && facingWall && reach >= C.climb.minWallHeight) this.startClimb(wall);
      }
    }

    this.integrate(dt);
  }

  // Ground and air movement.
  moveStep(dt, input) {
    const C = this.config;
    const speed = input.walk ? C.ground.walkSpeed : input.sprint ? C.ground.sprintSpeed : C.ground.speed;
    // On the ground, ease toward the wish velocity. In the air, keep
    // momentum unless the player steers.
    if (this.grounded) {
      // Accelerate toward the wish velocity, brake with decel when no key is
      // held, and let speed above the target (from a dash) bleed off slowly
      // so momentum carries.
      const vx = this.velocity.x;
      const vz = this.velocity.z;
      const cur = Math.hypot(vx, vz);
      const moving = input.wish.lengthSq() > 0;
      let rate = moving ? C.ground.accel : C.ground.decel;
      if (moving && cur > speed + 0.1 && vx * input.wish.x + vz * input.wish.z > 0.7 * cur) rate = C.ground.momentumDecay;
      const t = 1 - Math.exp(-rate * dt);
      this.velocity.x += (input.wish.x * speed - vx) * t;
      this.velocity.z += (input.wish.z * speed - vz) * t;
    } else if (input.wish.lengthSq() > 0) {
      // Air: only add speed along the input direction, up to the run speed,
      // so steering never eats momentum from jumps, pads or wall kicks.
      let wish = input.wish;
      let control = 1;
      if (this.kickAirControl > 0) {
        // Just after a wall kick: steer freely, but holding back toward the
        // wall can't cancel the launch.
        control = C.wallJump.airControl;
        const back = wish.dot(this.launch);
        if (back < 0) {
          wish = tmp2.copy(wish).addScaledVector(this.launch, -back);
          if (wish.lengthSq() < 1e-6) wish = null;
          else wish.normalize();
        }
      }
      if (wish) {
        const along = this.velocity.x * wish.x + this.velocity.z * wish.z;
        const add = THREE.MathUtils.clamp(speed - along, 0, C.air.accel * control * speed * dt);
        this.velocity.x += wish.x * add;
        this.velocity.z += wish.z * add;
      }
    }
    this.velocity.y -= C.air.gravity * dt;
    if (this.grounded && (input.jumpHeld || input.jumpPressed)) {
      this.velocity.y = C.air.jumpSpeed;
      this.grounded = false;
      this.kickBuffer = 0; // this press was the ground jump, not a kick
      this.events.push('jump');
    }
  }

  startClimb(wall) {
    if (wall.collider !== this.lastWall) this.climbTime = 0; // fresh wall, fresh climb
    this.lastWall = wall.collider;
    this.climbing = true;
    this.wallNormal.copy(wall.normal);
    this.events.push('climbStart');
  }

  stopClimb() {
    this.climbing = false;
  }

  climbStep(dt, wall, input) {
    const C = this.config.climb;
    this.wallNormal.copy(wall.normal);
    this.climbTime += dt;
    const t = this.climbTime / C.duration;
    if (t < 1) {
      this.velocity.y = THREE.MathUtils.lerp(C.speed, C.endSpeed, t);
    } else {
      // Out of climb: slide down the wall slowly.
      this.velocity.y = Math.max(this.velocity.y - this.config.air.gravity * dt, -C.slideSpeed);
    }
    // Drift along the wall with sideways input, and hug it.
    tmp.copy(input.wish).addScaledVector(wall.normal, -input.wish.dot(wall.normal));
    this.velocity.x = tmp.x * C.sideSpeed - wall.normal.x;
    this.velocity.z = tmp.z * C.sideSpeed - wall.normal.z;
  }

  // Wall kick timers: input buffer, cooldowns, contact grace.
  tickKickTimers(dt, input) {
    const W = this.config.wallJump;
    if (input.jumpPressed && !this.grounded) this.kickBuffer = W.inputBuffer;
    else this.kickBuffer = Math.max(0, this.kickBuffer - dt);
    this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.kickAirControl = Math.max(0, this.kickAirControl - dt);
    this.recentWallAge += dt;
    for (const [collider, t] of this.kickedWalls) {
      if (t <= dt) this.kickedWalls.delete(collider);
      else this.kickedWalls.set(collider, t - dt);
    }
  }

  // Start a wall kick: consume the press, pin to the wall for the contact
  // moment (or kick at once if anticipation is 0).
  beginKick(wall) {
    const W = this.config.wallJump;
    this.kickBuffer = 0;
    this.kickCooldown = W.cooldown;
    this.climbing = false;
    this.wallNormal.copy(wall.normal);
    this.kickPending = { wall, incoming: this.velocity.clone() };
    this.kickTimer = W.anticipation;
    this.events.push('wallContact');
    if (W.anticipation <= 0) this.performKick();
    else this.velocity.set(0, 0, 0);
  }

  // The kick: reflect the incoming horizontal velocity off the wall, keep
  // part of it, push away from the wall and launch upward.
  performKick() {
    const W = this.config.wallJump;
    const { wall, incoming } = this.kickPending;
    this.kickPending = null;
    const n = wall.normal;
    const h = tmp.set(incoming.x, 0, incoming.z);
    const into = h.dot(n);
    if (into < 0) h.addScaledVector(n, -2 * into); // reflect only what was heading into the wall
    h.multiplyScalar(W.momentumRetention).addScaledVector(n, W.launchStrength);
    if (h.length() > W.maxHorizontalSpeed) h.setLength(W.maxHorizontalSpeed);
    this.velocity.set(h.x, W.verticalImpulse, h.z);
    this.launch.copy(h).normalize();
    this.grounded = false;
    this.lastWall = wall.collider;
    this.kickedWalls.set(wall.collider, W.sameWallDelay);
    if (wall.corner) this.kickedWalls.set(wall.corner, W.sameWallDelay);
    this.kickAirControl = W.airControlTime;
    this.airDashes = this.config.dash.airDashes; // a kick restores the air dash
    this.regrab = 0.2; // no instant mantle on the wall just kicked
    this.wallNormal.copy(n);
    this.events.push('wallJump');
  }

  // Best surface to kick off: any collider whose side is within reach,
  // checked all around the body using the closest point on each box (so
  // front, diagonal, side and corner contacts all work). Only vertical
  // faces count: the surface must overlap the body's height by minOverlap,
  // which rules out floors, ceilings and low curbs. Among candidates, the
  // one the player is moving into most wins, then the closest.
  findKickWall() {
    const C = this.config;
    const W = C.wallJump;
    const p = this.position;
    const range = C.body.radius + W.detectDistance;
    let best = null;
    let bestScore = Infinity;
    let second = null;
    let secondScore = Infinity;
    for (const collider of this.arena.colliders) {
      if (collider.kind === 'floor' || (this.kickedWalls.get(collider) ?? 0) > 0) continue;
      const { box } = collider;
      const overlap = Math.min(box.max.y, p.y + C.body.height) - Math.max(box.min.y, p.y);
      if (overlap < W.minOverlap) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1e-6) continue;
      const normal = new THREE.Vector3(dx / d, 0, dz / d);
      const into = Math.max(0, -(this.velocity.x * normal.x + this.velocity.z * normal.z));
      const score = d - 0.03 * into;
      const cand = { collider, normal, top: box.max.y };
      if (score < bestScore) {
        second = best;
        secondScore = bestScore;
        bestScore = score;
        best = cand;
      } else if (score < secondScore) {
        second = cand;
        secondScore = score;
      }
    }
    // Inside corner: two walls in reach at a clear angle to each other. Kick
    // off both at once, out along the corner's bisector.
    if (best && second && best.normal.dot(second.normal) < 0.5) {
      best = { collider: best.collider, normal: best.normal.clone().add(second.normal).normalize(), top: Math.min(best.top, second.top), corner: second.collider };
    }
    if (best) {
      this.recentWall = best;
      this.recentWallAge = 0;
    } else if (this.recentWall && this.recentWallAge <= W.contactGrace && !this.kickedWalls.has(this.recentWall.collider)) {
      best = this.recentWall; // just drifted out of range: still counts
    }
    return best;
  }

  // ------------------------------------------------------------ wall run
  // The wall face beside the body that a run can use: an axis-aligned side
  // of a box, within reach, rising well above the feet. With `normal`, only
  // a face of that orientation counts (to follow one wall across the boxes
  // it is built from). Returns { collider, normal, face, plane, top } or null.
  findRunWall(normal = null) {
    const C = this.config;
    const R = C.wallRun;
    const p = this.position;
    const range = C.body.radius + R.detectDistance;
    let best = null;
    let bestDist = Infinity;
    for (const collider of this.arena.colliders) {
      if (collider.kind === 'floor') continue;
      const { box } = collider;
      if (box.max.y < p.y + R.minWallAbove || box.min.y > p.y + 0.5) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1e-6 || d >= bestDist) continue;
      // Only flat faces: the body must be beside the face, not past its
      // edge (corners and faces hidden behind a neighbouring box don't count).
      let nx = 0;
      let nz = 0;
      if (dz === 0 && dx !== 0) nx = Math.sign(dx);
      else if (dx === 0 && dz !== 0) nz = Math.sign(dz);
      else continue;
      if (normal && nx * normal.x + nz * normal.z < 0.99) continue;
      const face = nx > 0 ? box.max.x : nx < 0 ? box.min.x : nz > 0 ? box.max.z : box.min.z;
      bestDist = d;
      best = { collider, normal: new THREE.Vector3(nx, 0, nz), face, plane: `${nx},${nz},${face.toFixed(2)}`, top: box.max.y };
    }
    return best;
  }

  // Start a wall run if a wall is beside the body and the motion runs along it.
  tryWallRun() {
    const R = this.config.wallRun;
    if (!R.enabled || this.wallRunRearm || this.velocity.y < -R.maxFallSpeed) return false;
    const wall = this.findRunWall();
    if (!wall || (R.sameWallOncePerAir && this.ranPlanes.has(wall.plane))) return false;
    const n = wall.normal;
    const hx = this.velocity.x;
    const hz = this.velocity.z;
    const into = hx * n.x + hz * n.z;
    if (into > 0.5) return false; // moving away from it
    const ax = hx - n.x * into;
    const az = hz - n.z * into;
    const along = Math.hypot(ax, az);
    const total = Math.hypot(hx, hz);
    if (along < R.minSpeed || along < total * Math.cos(THREE.MathUtils.degToRad(R.maxApproachAngle))) return false;
    const dir = new THREE.Vector3(ax / along, 0, az / along);
    this.wallRun = {
      normal: n.clone(),
      dir,
      // +1: wall on the runner's right, -1: on the left.
      side: Math.sign(dir.z * n.x - dir.x * n.z) || 1,
      t: 0,
      plane: wall.plane,
      face: wall.face,
      entrySpeed: along,
    };
    this.ranPlanes.add(wall.plane);
    this.velocity.set(dir.x * along, Math.max(this.velocity.y, R.startUpSpeed), dir.z * along);
    this.wallNormal.copy(n);
    this.kickAirControl = 0;
    this.airDashes = this.config.dash.airDashes; // touching a wall restores the air dash
    this.events.push('wallRunStart');
    return true;
  }

  // Keep the body at a fixed gap from the wall plane.
  hugWall() {
    const W = this.wallRun;
    if (!W) return;
    const gap = this.config.body.radius + this.config.wallRun.wallGap;
    if (W.normal.x !== 0) this.position.x = W.face + W.normal.x * gap;
    else this.position.z = W.face + W.normal.z * gap;
  }

  wallRunStep(dt, input) {
    const R = this.config.wallRun;
    const W = this.wallRun;
    W.t += dt;
    if (!input.jumpHeld) return this.leapOffWall(dt);
    if (input.wish.dot(W.normal) > R.pullAway || W.t >= R.maxDuration) return this.endWallRun('drop', dt);
    const wall = this.findRunWall(W.normal);
    if (!wall || Math.abs(wall.face - W.face) > 0.05) {
      // Ran off the end of the wall (or onto a different one): fall, keeping speed.
      return this.endWallRun('off', dt);
    }
    // Speed along the wall: slow entries build up, fast ones bleed off slowly.
    let along = this.velocity.x * W.dir.x + this.velocity.z * W.dir.z;
    const rate = along < R.speed ? R.speedAccel : R.speedDecay;
    along += (R.speed - along) * (1 - Math.exp(-rate * dt));
    // Low gravity, back to full over the last stretch: the Mirror's Edge arc.
    const left = R.maxDuration - W.t;
    const g = THREE.MathUtils.lerp(1, R.gravityScale, THREE.MathUtils.clamp(left / R.gravityRampTime, 0, 1));
    this.velocity.set(W.dir.x * along, this.velocity.y - this.config.air.gravity * g * dt, W.dir.z * along);
    const before = this.position.clone();
    this.integrate(dt);
    this.hugWall();
    if (this.grounded) return this.endWallRun('land');
    // Something in the way ahead: stop the run.
    const moved = (this.position.x - before.x) * W.dir.x + (this.position.z - before.z) * W.dir.z;
    if (moved < along * dt * 0.3) this.endWallRun('blocked');
  }

  // Release jump: spring off the wall, up and away, keeping the run speed.
  leapOffWall(dt) {
    const R = this.config.wallRun;
    const W = this.wallRun;
    const along = Math.max(0, this.velocity.x * W.dir.x + this.velocity.z * W.dir.z) * R.jumpCarry;
    this.velocity.set(W.dir.x * along + W.normal.x * R.jumpOut, R.jumpUp, W.dir.z * along + W.normal.z * R.jumpOut);
    this.launch.set(this.velocity.x, 0, this.velocity.z).normalize();
    this.kickAirControl = this.config.wallJump.airControlTime;
    this.wallNormal.copy(W.normal);
    this.wallRun = null;
    this.kickCooldown = this.config.wallJump.cooldown;
    this.events.push('wallRunJump');
    this.integrate(dt);
  }

  endWallRun(reason, dt = 0) {
    const R = this.config.wallRun;
    const W = this.wallRun;
    if (!W) return;
    this.wallRun = null;
    this.wallRunRearm = true;
    if (reason === 'drop') {
      this.velocity.x += W.normal.x * R.dropPush;
      this.velocity.z += W.normal.z * R.dropPush;
    }
    this.wallRunEndReason = reason;
    this.events.push('wallRunEnd');
    if (dt > 0) this.integrate(dt);
  }

  // ------------------------------------------------------------ vault / mantle
  // Parkour traversal is a scripted move along a path computed from the
  // obstacle (not a blind hop), so the body clears it cleanly and the
  // animation can be timed to it exactly. Physics owns the path; the
  // animator only reads `traverse.u` (0..1) and `traverse.duration`.

  // The ledge or obstacle in front: nearest face within reach that the
  // move direction points into, with its top in climbable range.
  findLedge(dir, airborne) {
    const C = this.config;
    const P = C.parkour;
    const p = this.position;
    const range = C.body.radius + P.detectDistance;
    const minInto = Math.cos(THREE.MathUtils.degToRad(C.wall.maxAngle));
    const maxReach = airborne ? P.mantleReach : P.groundMantleMax;
    let best = null;
    let bestScore = Infinity;
    for (const collider of this.arena.colliders) {
      if (collider.kind === 'floor' || collider.kind === 'pole') continue;
      const { box } = collider;
      const reach = box.max.y - p.y;
      if (reach > maxReach || reach < (airborne ? -0.4 : C.body.stepHeight)) continue;
      if (box.min.y > p.y + C.body.height + 0.6) continue; // overhead and out of reach
      // Too small to put a hand or foot on (posts, thin rails).
      if (Math.min(box.max.x - box.min.x, box.max.z - box.min.z) < 0.25 && Math.max(box.max.x - box.min.x, box.max.z - box.min.z) < 0.5) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1e-6) continue;
      const normal = new THREE.Vector3(dx / d, 0, dz / d);
      const into = -(dir.x * normal.x + dir.z * normal.z);
      if (into < minInto) continue;
      const score = d - into * 0.3;
      if (score >= bestScore) continue;
      bestScore = score;
      const depth = Math.abs(normal.x) > Math.abs(normal.z) ? box.max.x - box.min.x : box.max.z - box.min.z;
      best = { collider, normal, top: box.max.y, depth, contact: new THREE.Vector3(cx, box.max.y, cz), dist: d };
    }
    return best;
  }

  // Would the body fit standing at `pos` (feet)?
  fits(pos) {
    const C = this.config.body;
    for (const { box } of this.arena.colliders) {
      if (box.max.y <= pos.y + 0.05 || box.min.y >= pos.y + C.height) continue;
      const cx = THREE.MathUtils.clamp(pos.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(pos.z, box.min.z, box.max.z);
      if ((pos.x - cx) ** 2 + (pos.z - cz) ** 2 < (C.radius * 0.9) ** 2) return false;
    }
    return true;
  }

  groundBelow(x, z, fromY, maxDrop) {
    this.ray.set(tmp.set(x, fromY, z), this.down);
    this.ray.far = maxDrop;
    const hit = this.ray.intersectObjects(this.arena.walkables, false)[0];
    return hit ? hit.point.y : null;
  }

  tryParkour(input) {
    const P = this.config.parkour;
    const airborne = !this.grounded;
    const h = Math.hypot(this.velocity.x, this.velocity.z);
    // Direction: the input, else the way we are moving, else the aim.
    const dir = input.wish.lengthSq() > 0 ? input.wish : h > 1 ? tmp2.set(this.velocity.x / h, 0, this.velocity.z / h) : input.facing;
    if (!dir) return false;
    const ledge = this.findLedge(dir, airborne);
    if (!ledge) return false;
    const towards = -(this.velocity.x * ledge.normal.x + this.velocity.z * ledge.normal.z);
    if (!airborne && towards > P.approachMinSpeed && ledge.dist - this.config.body.radius > P.plantDistance) {
      // Only run up to it if the ground carries on to the plant point
      // (otherwise, e.g. at the end of a dumpster, go from here).
      const run = ledge.dist - this.config.body.radius - P.plantDistance;
      const gx = this.position.x - ledge.normal.x * run;
      const gz = this.position.z - ledge.normal.z * run;
      const g = this.groundBelow(gx, gz, this.position.y + this.config.body.stepHeight, this.config.body.stepHeight * 2);
      if (g !== null) return 'approach';
    }
    const reach = ledge.top - this.position.y;
    const vault = ledge.depth <= P.vaultMaxDepth && reach <= P.vaultMaxHeight;
    return this.startTraverse(vault ? 'vault' : 'mantle', ledge, input);
  }

  // Build the path for a vault or mantle. Returns false if there is no room.
  startTraverse(type, ledge, input) {
    const C = this.config;
    const P = C.parkour;
    const n = ledge.normal;
    const p0 = this.position.clone();
    const into = Math.max(0, -(this.velocity.x * n.x + this.velocity.z * n.z));
    const along = new THREE.Vector3(this.velocity.x, 0, this.velocity.z).addScaledVector(n, -(this.velocity.x * n.x + this.velocity.z * n.z));
    const top = ledge.top;
    const T = { type, t: 0, u: 0, normal: n.clone(), top, p0 };
    if (type === 'vault') {
      // Two styles, picked by how fast you come in: a fast vault (both
      // hands on the top, legs swung over together low along the
      // obstacle, run speed kept) or, slower, a step-over (hands plant,
      // one foot steps up and over, about walking speed after).
      const fast = into >= P.fastVaultSpeed;
      T.style = fast ? 'fast' : 'slow';
      const speed = fast ? Math.max(P.vaultMinForwardSpeed, into) : Math.max(P.slowVaultExitSpeed, into);
      // Faster vaults carry further before touching down.
      const far = ledge.contact.clone().addScaledVector(n, -(ledge.depth + C.body.radius + P.vaultLanding + speed * P.vaultCarry));
      const ground = this.groundBelow(far.x, far.z, top + 0.5, 30);
      far.y = ground !== null && ground > top - P.vaultMaxDrop ? ground : top - P.vaultMaxDrop;
      if (!this.fits(far)) return false;
      const dist = Math.hypot(far.x - p0.x, far.z - p0.z);
      T.duration = fast ? THREE.MathUtils.clamp(dist / speed, P.vaultTime[0], P.vaultTime[1]) : P.slowVaultTime;
      T.p1 = far;
      // Cubic Bezier heights chosen so the path's middle clears top + clearance.
      const clearance = fast ? P.vaultClearance : P.slowVaultClearance;
      T.peak = (top + clearance - 0.125 * (p0.y + far.y)) / 0.75;
      T.exit = along.addScaledVector(n, -speed);
      T.exit.y = 0;
    } else {
      // Pull up: rise at the face to the top, then step in onto it.
      const wallPoint = ledge.contact.clone().addScaledVector(n, C.body.radius + 0.02);
      const onTop = ledge.contact.clone().addScaledVector(n, -Math.min(ledge.depth * 0.5, C.body.radius + P.mantleStepIn));
      onTop.y = top;
      if (!this.fits(onTop)) return false;
      const rise = Math.max(0, top - p0.y);
      T.duration = THREE.MathUtils.clamp(P.mantleTime[0] + rise * P.mantleTime[1], P.mantleTime[2], P.mantleTime[3]);
      T.wall = wallPoint;
      T.p1 = onTop;
      T.split = P.mantleRiseShare;
      const keep = Math.max(P.mantleForwardSpeed, into * P.mantleMomentum);
      T.exit = new THREE.Vector3(-n.x * keep, 0, -n.z * keep);
    }
    this.traverse = T;
    this.velocity.set(0, 0, 0);
    this.climbing = false;
    this.grounded = false;
    this.dashTime = 0;
    this.wallNormal.copy(n);
    this.events.push(type);
    return true;
  }

  traverseStep(dt) {
    const T = this.traverse;
    const prev = tmp2.copy(this.position);
    T.t += dt;
    const u = Math.min(1, T.t / T.duration);
    T.u = u;
    const p = this.position;
    if (T.type === 'vault') {
      // Horizontal: steady for a fast vault; a step-over lingers over the top.
      const e = T.style === 'slow' ? u * u * (3 - 2 * u) * 0.6 + u * 0.4 : u;
      p.x = T.p0.x + (T.p1.x - T.p0.x) * e;
      p.z = T.p0.z + (T.p1.z - T.p0.z) * e;
      const a = 1 - u;
      p.y = a * a * a * T.p0.y + 3 * a * a * u * T.peak + 3 * a * u * u * T.peak + u * u * u * T.p1.y;
    } else if (u < T.split) {
      // Rise: quick start, slowing as the hips reach the top; slide to the face.
      const r = u / T.split;
      const ease = 1 - (1 - r) * (1 - r);
      p.x = T.p0.x + (T.wall.x - T.p0.x) * Math.min(1, r * 2);
      p.z = T.p0.z + (T.wall.z - T.p0.z) * Math.min(1, r * 2);
      p.y = T.p0.y + (T.top - T.p0.y) * ease;
    } else {
      // Step in onto the top.
      const r = (u - T.split) / (1 - T.split);
      const ease = r * r * (3 - 2 * r);
      p.x = T.wall.x + (T.p1.x - T.wall.x) * ease;
      p.z = T.wall.z + (T.p1.z - T.wall.z) * ease;
      p.y = T.top + 0.04 * Math.sin(Math.PI * r);
    }
    if (dt > 0) this.velocity.copy(p).sub(prev).divideScalar(dt);
    if (u >= 1) {
      // Hand back to physics with the exit momentum.
      this.velocity.copy(T.exit);
      this.traverse = null;
      this.resolveHorizontal();
      this.integrate(0); // ground probe at the landing spot
    }
  }

  integrate(dt) {
    const C = this.config;
    const prevY = this.position.y;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.resolveHorizontal();
    this.position.y += this.velocity.y * dt;

    // Ground probe: cast down from above the feet so ramps and steps work.
    const wasGrounded = this.grounded;
    const top = Math.max(prevY, this.position.y) + C.body.stepHeight;
    this.ray.set(tmp.set(this.position.x, top, this.position.z), this.down);
    this.ray.far = top - this.position.y + (wasGrounded ? C.body.stepHeight : 0.02);
    const hit = this.ray.intersectObjects(this.arena.walkables, false)[0];
    this.grounded = false;
    if (hit && this.velocity.y <= 0) {
      this.position.y = hit.point.y;
      this.velocity.y = 0;
      this.grounded = true;
      if (!wasGrounded) this.events.push('land');
      this.climbing = false;
      this.climbTime = 0;
      this.lastWall = null;
      this.ranPlanes.clear();
    }

    // Jump pads.
    for (const pad of this.arena.jumpPads) {
      const dx = this.position.x - pad.position.x;
      const dz = this.position.z - pad.position.z;
      if (this.grounded && dx * dx + dz * dz < pad.radius * pad.radius && this.position.y < pad.position.y + 0.5) {
        this.velocity.copy(pad.launch);
        this.grounded = false;
        this.events.push('jump');
      }
    }
  }

  // Nearest wall the body is touching (within detectDistance), as
  // { collider, normal, top }. Walls are the arena's axis-aligned boxes.
  findWall() {
    const C = this.config;
    const p = this.position;
    const range = C.body.radius + C.wall.detectDistance;
    let best = null;
    let bestDist = Infinity;
    for (const collider of this.arena.colliders) {
      const { box } = collider;
      if (box.max.y <= p.y + C.body.stepHeight || box.min.y >= p.y + C.body.height - 0.2) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1e-6 || d >= bestDist) continue;
      bestDist = d;
      const normal = new THREE.Vector3(dx / d, 0, dz / d);
      const depth = Math.abs(normal.x) > Math.abs(normal.z) ? box.max.x - box.min.x : box.max.z - box.min.z;
      best = { collider, normal, top: box.max.y, depth };
    }
    return best;
  }

  // Push the player cylinder out of any box it overlaps in XZ.
  resolveHorizontal() {
    const C = this.config.body;
    const p = this.position;
    for (const { box } of this.arena.colliders) {
      if (box.max.y <= p.y + C.stepHeight || box.min.y >= p.y + C.height) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= C.radius * C.radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x += (dx / d) * (C.radius - d);
        p.z += (dz / d) * (C.radius - d);
      } else {
        // Center is inside the box: exit along the shallowest axis.
        const pen = [
          [p.x - box.min.x + C.radius, -1, 0],
          [box.max.x - p.x + C.radius, 1, 0],
          [p.z - box.min.z + C.radius, 0, -1],
          [box.max.z - p.z + C.radius, 0, 1],
        ].sort((a, b) => a[0] - b[0])[0];
        p.x += pen[1] * pen[0];
        p.z += pen[2] * pen[0];
      }
    }
  }
}
