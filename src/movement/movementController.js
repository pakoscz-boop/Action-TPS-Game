import * as THREE from 'three';
import { MOVEMENT_CONFIG } from './movementConfig.js';

// Central movement controller: owns the player's position, velocity and
// movement state, and is the only code that moves the player. It runs on a
// fixed timestep (driven by the caller), so results don't depend on frame
// rate. Animation and camera only read its state.
//
// States: grounded, airborne, climbing (switched off in the config), plus
// one-shot events (jump, wallJump, vault, mantle, land) the animator reacts to.

const tmp = new THREE.Vector3();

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
  }

  // input: { wish: unit Vector3 in world space (or zero), sprint, walk, jumpHeld, jumpPressed }
  step(dt, input) {
    const C = this.config;
    this.regrab = Math.max(0, this.regrab - dt);
    const wall = this.findWall();
    const into = wall ? -input.wish.dot(wall.normal) : 0; // 1 = pushing straight into the wall
    const facingWall = into >= Math.cos(THREE.MathUtils.degToRad(C.wall.maxAngle));
    const reach = wall ? wall.top - this.position.y : 0;
    const P = C.parkour;

    if (this.climbing) {
      if (!C.climb.enabled || !wall || wall.collider !== this.lastWall) this.stopClimb();
      else if (input.jumpPressed) this.wallJump(wall, input);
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
      if (!startedGrounded && !this.grounded && wall && this.regrab <= 0) {
        if (input.jumpPressed) this.wallJump(wall, input);
        else if (facingWall && reach > C.body.stepHeight && reach <= P.mantleReach) {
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
      const t = 1 - Math.exp(-C.ground.accel * dt);
      this.velocity.x += (input.wish.x * speed - this.velocity.x) * t;
      this.velocity.z += (input.wish.z * speed - this.velocity.z) * t;
    } else if (input.wish.lengthSq() > 0) {
      // Air: only add speed along the input direction, up to the run speed,
      // so steering never eats momentum from jumps, pads or wall kicks.
      const along = this.velocity.x * input.wish.x + this.velocity.z * input.wish.z;
      const add = THREE.MathUtils.clamp(speed - along, 0, C.air.accel * speed * dt);
      this.velocity.x += input.wish.x * add;
      this.velocity.z += input.wish.z * add;
    }
    this.velocity.y -= C.air.gravity * dt;
    if (this.grounded && (input.jumpHeld || input.jumpPressed)) {
      this.velocity.y = C.air.jumpSpeed;
      this.grounded = false;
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

  wallJump(wall, input) {
    const C = this.config;
    tmp.copy(input.wish).addScaledVector(wall.normal, -input.wish.dot(wall.normal)); // along the wall
    this.velocity.set(0, C.wall.jumpUp, 0)
      .addScaledVector(wall.normal, C.wall.jumpOut)
      .addScaledVector(tmp, C.ground.speed * C.wall.jumpCarry);
    this.climbing = false;
    this.lastWall = wall.collider;
    this.regrab = C.wall.regrabDelay;
    this.wallNormal.copy(wall.normal); // the animator plants the kick on this wall
    this.events.push('wallJump');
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
