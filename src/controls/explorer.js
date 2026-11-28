import * as THREE from 'three';

// Map viewer camera: overview orbit, noclip fly, and a basic walk mode for
// judging scale. This is a level-design tool only. It is NOT the game's
// movement controller, which will be built separately (Phase 1 of the
// movement plan) on top of the collision data buildArena() exports.

export const EXPLORER_CONFIG = {
  lookSensitivity: 0.0022,
  fly: { speed: 18, fastSpeed: 45 },
  walk: {
    speed: 8,
    sprintSpeed: 13,
    groundAccel: 14,
    airAccel: 3,
    gravity: 25,
    jumpSpeed: 9,
    eyeHeight: 1.6,
    height: 1.8,
    radius: 0.4,
    stepHeight: 0.45,
  },
  overview: { radius: 72, height: 46, speed: 0.05 },
  fixedStep: 1 / 120,
};

const MODES = ['overview', 'fly', 'walk'];

export class Explorer {
  constructor(camera, dom, arena, onChange = () => {}) {
    this.camera = camera;
    this.dom = dom;
    this.arena = arena;
    this.onChange = onChange;
    this.mode = 'overview';
    this.yaw = -Math.PI / 2;
    this.pitch = -0.25;
    this.position = new THREE.Vector3(-58, 14, 0); // feet position in walk mode
    this.velocity = new THREE.Vector3();
    this.grounded = false;
    this.keys = new Set();
    this.locked = false;
    this.overviewAngle = 0.6;
    this.accumulator = 0;
    this.ray = new THREE.Raycaster();
    this.ray.firstHitOnly = true;
    camera.rotation.order = 'YXZ';

    // Mouse look uses pointer lock. Where the browser refuses it (some
    // embedded frames, touchpads), fall back to holding a mouse button to look.
    this.dragLook = false;
    this.dragging = false;
    dom.addEventListener('click', () => this.start());
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === dom) this.setActive(true);
      else if (!this.dragLook) this.setActive(false);
    });
    document.addEventListener('pointerlockerror', () => this.startDragLook());
    dom.addEventListener('mousedown', () => (this.dragging = true));
    addEventListener('mouseup', () => (this.dragging = false));
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.mode === 'overview') return;
      if (this.dragLook && !this.dragging) return;
      this.yaw -= e.movementX * EXPLORER_CONFIG.lookSensitivity;
      this.pitch -= e.movementY * EXPLORER_CONFIG.lookSensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    });
    addEventListener('keydown', (e) => this.onKey(e, true));
    addEventListener('keyup', (e) => this.onKey(e, false));
    addEventListener('blur', () => this.keys.clear());
  }

  start() {
    if (this.locked) return;
    try {
      const req = this.dom.requestPointerLock();
      if (req && req.catch) req.catch(() => this.startDragLook());
    } catch {
      this.startDragLook();
    }
  }

  startDragLook() {
    this.dragLook = true;
    this.setActive(true);
  }

  setActive(active) {
    this.locked = active;
    if (active && this.mode === 'overview') {
      // First click: start above the Blue spawn deck, looking down the map.
      this.setMode('fly');
      this.position.set(-58, 12, 0);
      this.yaw = -Math.PI / 2;
      this.pitch = -0.2;
    }
    if (!active) this.keys.clear();
    this.onChange();
  }

  onKey(e, down) {
    if (down && e.code === 'Escape' && this.dragLook) {
      this.dragLook = false;
      this.setActive(false);
      return;
    }
    if (down && ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
    if (down) this.keys.add(e.code);
    else this.keys.delete(e.code);
    if (!down || e.repeat) return;
    if (e.code === 'KeyF') this.setMode(this.mode === 'walk' ? 'fly' : 'walk');
    if (e.code === 'KeyO') this.setMode('overview');
    if (e.code === 'Digit1') this.teleport(this.arena.spawns.blue[0]);
    if (e.code === 'Digit2') this.teleport(this.arena.spawns.red[0]);
    if (e.code === 'Digit3') this.teleport({ position: new THREE.Vector3(0, 6, -5), yaw: 0 });
  }

  setMode(mode) {
    if (!MODES.includes(mode) || mode === this.mode) return;
    if (this.mode === 'overview') {
      // Leave the orbit from where the camera currently is.
      this.position.copy(this.camera.position);
      if (mode === 'walk') this.position.y -= EXPLORER_CONFIG.walk.eyeHeight;
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    } else if (this.mode === 'fly' && mode === 'walk') {
      this.position.y -= EXPLORER_CONFIG.walk.eyeHeight;
    } else if (this.mode === 'walk' && mode === 'fly') {
      this.position.y += EXPLORER_CONFIG.walk.eyeHeight;
    }
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.mode = mode;
    this.onChange();
  }

  teleport(spawn) {
    if (this.mode === 'overview') this.setMode('walk');
    this.position.copy(spawn.position);
    if (this.mode === 'fly') this.position.y += EXPLORER_CONFIG.walk.eyeHeight;
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.velocity.set(0, 0, 0);
  }

  wishDir() {
    const k = this.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    return forward.multiplyScalar(f).addScaledVector(right, r).normalize();
  }

  update(dt, time) {
    if (this.mode === 'overview') return this.updateOverview(dt);
    // Fixed timestep so walk physics is frame-rate independent.
    this.accumulator = Math.min(this.accumulator + dt, 0.25);
    const step = EXPLORER_CONFIG.fixedStep;
    while (this.accumulator >= step) {
      if (this.locked) {
        if (this.mode === 'fly') this.stepFly(step);
        else this.stepWalk(step);
      }
      this.accumulator -= step;
    }
    const eye = this.mode === 'walk' ? EXPLORER_CONFIG.walk.eyeHeight : 0;
    this.camera.position.set(this.position.x, this.position.y + eye, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  updateOverview(dt) {
    const o = EXPLORER_CONFIG.overview;
    this.overviewAngle += dt * o.speed;
    this.camera.position.set(Math.cos(this.overviewAngle) * o.radius, o.height, Math.sin(this.overviewAngle) * o.radius * 0.8);
    this.camera.lookAt(0, 2, 0);
  }

  stepFly(dt) {
    const c = EXPLORER_CONFIG.fly;
    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? c.fastSpeed : c.speed;
    const k = this.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const u = (k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0);
    const look = new THREE.Vector3();
    this.camera.getWorldDirection(look);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).negate();
    const move = look.multiplyScalar(f).addScaledVector(right, r).add(new THREE.Vector3(0, u, 0));
    if (move.lengthSq() > 0) this.position.addScaledVector(move.normalize(), speed * dt);
  }

  stepWalk(dt) {
    const c = EXPLORER_CONFIG.walk;
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const wish = this.wishDir().multiplyScalar(sprint ? c.sprintSpeed : c.speed);
    // On the ground, ease toward the wish velocity. In the air, keep momentum
    // unless the player steers.
    if (this.grounded || wish.lengthSq() > 0) {
      const accel = this.grounded ? c.groundAccel : c.airAccel;
      const t = 1 - Math.exp(-accel * dt);
      this.velocity.x += (wish.x - this.velocity.x) * t;
      this.velocity.z += (wish.z - this.velocity.z) * t;
    }
    this.velocity.y -= c.gravity * dt;
    if (this.grounded && this.keys.has('Space')) {
      this.velocity.y = c.jumpSpeed;
      this.grounded = false;
    }

    const prevY = this.position.y;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.resolveHorizontal();
    this.position.y += this.velocity.y * dt;

    // Ground probe: cast down from above the feet so ramps and steps work.
    const wasGrounded = this.grounded;
    const top = Math.max(prevY, this.position.y) + c.stepHeight;
    const reach = top - this.position.y + (wasGrounded ? c.stepHeight : 0.02);
    this.ray.set(new THREE.Vector3(this.position.x, top, this.position.z), new THREE.Vector3(0, -1, 0));
    this.ray.far = reach;
    const hit = this.ray.intersectObjects(this.arena.walkables, false)[0];
    this.grounded = false;
    if (hit && this.velocity.y <= 0) {
      this.position.y = hit.point.y;
      this.velocity.y = 0;
      this.grounded = true;
    }

    for (const pad of this.arena.jumpPads) {
      const dx = this.position.x - pad.position.x;
      const dz = this.position.z - pad.position.z;
      if (this.grounded && dx * dx + dz * dz < pad.radius * pad.radius && this.position.y < pad.position.y + 0.5) {
        this.velocity.copy(pad.launch);
        this.grounded = false;
      }
    }

    if (this.position.y < -30) this.teleport(this.arena.spawns.blue[0]);
  }

  // Push the player cylinder out of any box it overlaps in XZ.
  resolveHorizontal() {
    const c = EXPLORER_CONFIG.walk;
    const p = this.position;
    for (const { box } of this.arena.colliders) {
      if (box.max.y <= p.y + c.stepHeight || box.min.y >= p.y + c.height) continue;
      const cx = THREE.MathUtils.clamp(p.x, box.min.x, box.max.x);
      const cz = THREE.MathUtils.clamp(p.z, box.min.z, box.max.z);
      let dx = p.x - cx;
      let dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= c.radius * c.radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x += (dx / d) * (c.radius - d);
        p.z += (dz / d) * (c.radius - d);
      } else {
        // Center is inside the box: exit along the shallowest axis.
        const pen = [
          [p.x - box.min.x + c.radius, -1, 0],
          [box.max.x - p.x + c.radius, 1, 0],
          [p.z - box.min.z + c.radius, 0, -1],
          [box.max.z - p.z + c.radius, 0, 1],
        ].sort((a, b) => a[0] - b[0])[0];
        p.x += pen[1] * pen[0];
        p.z += pen[2] * pen[0];
      }
    }
  }

  get status() {
    const p = this.camera.position;
    return {
      mode: this.mode,
      locked: this.locked,
      position: `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`,
      speed: Math.hypot(this.velocity.x, this.velocity.z).toFixed(1),
    };
  }
}
