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
    this.launch = new THREE.Vector3(); // horizontal launch direction of the last kick
    // Dash state.
    this.dashTime = 0; // s left in the current dash (0 = not dashing)
    this.dashCooldown = 0;
    this.airDashes = config.dash.airDashes;
    this.dashDir = new THREE.Vector3(0, 0, -1);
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
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.airDashes = this.config.dash.airDashes;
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

    const wall = this.findWall();
    const into = wall ? -input.wish.dot(wall.normal) : 0; // 1 = pushing straight into the wall
    const facingWall = into >= Math.cos(THREE.MathUtils.degToRad(C.wall.maxAngle));
    const reach = wall ? wall.top - this.position.y : 0;
    const P = C.parkour;

    if (this.climbing) {
      if (!C.climb.enabled || !wall || wall.collider !== this.lastWall) this.stopClimb();
      else if (input.jumpPressed) this.beginKick(wall);
      else if (!facingWall) this.stopClimb();
      else if (reach <= P.mantleReach) this.mantle(wall);
      else this.climbStep(dt, wall, input);
    }

    if (!this.climbing) {
      const startedGrounded = this.grounded;
      // Running into low cover: vault it, or mantle onto it if it's deep.
      if (startedGrounded && wall && facingWall && reach > C.body.stepHeight && reach <= P.vaultMaxHeight) {
        const towardWall = -(this.velocity.x * wall.normal.x + this.velocity.z * wall.normal.z);
        if (towardWall >= P.vaultMinSpeed || input.jumpPressed) {
          if (wall.depth <= P.vaultMaxDepth) this.vault(wall);
          else this.mantle(wall);
          this.integrate(dt);
          return;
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
      }
      if (!startedGrounded && !this.grounded && wall && this.regrab <= 0) {
        if (facingWall && reach > C.body.stepHeight && reach <= P.mantleReach) {
          if (wall.depth <= P.vaultMaxDepth && reach <= P.vaultMaxHeight) this.vault(wall);
          else this.mantle(wall);
        } else if (C.climb.enabled && facingWall && reach >= C.climb.minWallHeight) this.startClimb(wall);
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

  // Pull up onto a ledge: rise just above the top, then move onto it.
  mantle(wall) {
    const C = this.config;
    const rise = Math.max(0, wall.top - this.position.y) + C.parkour.mantleClearance;
    this.velocity.y = Math.sqrt(2 * C.air.gravity * rise);
    this.velocity.x = -wall.normal.x * C.parkour.mantleForwardSpeed;
    this.velocity.z = -wall.normal.z * C.parkour.mantleForwardSpeed;
    this.climbing = false;
    this.grounded = false;
    this.regrab = 0.3;
    this.wallNormal.copy(wall.normal);
    this.events.push('mantle');
  }

  // Hop over low cover, keeping (or gaining) forward speed.
  vault(wall) {
    const C = this.config;
    const P = C.parkour;
    const rise = Math.max(0, wall.top - this.position.y) + P.vaultClearance;
    const forward = Math.max(P.vaultMinForwardSpeed, -(this.velocity.x * wall.normal.x + this.velocity.z * wall.normal.z));
    // Keep sideways momentum, replace the into-wall part with the vault speed.
    const along = tmp.set(this.velocity.x, 0, this.velocity.z).addScaledVector(wall.normal, -tmp.dot(wall.normal));
    this.velocity.set(along.x - wall.normal.x * forward, Math.sqrt(2 * C.air.gravity * rise), along.z - wall.normal.z * forward);
    this.climbing = false;
    this.grounded = false;
    this.regrab = 0.3;
    this.wallNormal.copy(wall.normal);
    this.events.push('vault');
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
