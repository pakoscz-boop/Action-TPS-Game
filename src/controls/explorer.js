import * as THREE from 'three';
import { MovementController } from '../movement/movementController.js';

// Player input and modes: the overview orbit, noclip free fly, and the
// player ("walk" mode). In walk mode the movement controller
// (src/movement/movementController.js) moves the player and the third-person
// camera (src/player/thirdPersonCamera.js) places the camera; this class turns
// keys and mouse into input and owns the aim.

export const EXPLORER_CONFIG = {
  lookSensitivity: 0.0022,
  fly: { speed: 18, fastSpeed: 45 },
  walk: { eyeHeight: 1.6 }, // free-fly teleport height
  overview: { radius: 72, height: 46, speed: 0.05 },
  fixedStep: 1 / 120,
  // Free-look camera (V toggles, or hold Left Alt): the mouse orbits the
  // camera around the player while movement and aim stay where they were.
  freeLook: { minDistance: 1.2, maxDistance: 9, startDistance: 3.4, zoomStep: 0.0015 },
  slowMotion: 0.25, // time scale while slow motion (T) is on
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
    this.movement = new MovementController(arena);
    this.position = this.movement.position; // feet in walk mode, camera in free fly
    this.position.set(-58, 14, 0);
    this.velocity = this.movement.velocity;
    this.jumpQueued = false;
    this.dashQueued = false;
    this.lastTap = { code: null, time: -1 }; // for double-tap dash
    this.freeLookToggle = false;
    this.orbit = { yaw: 0, pitch: -0.2, distance: EXPLORER_CONFIG.freeLook.startDistance };
    this.timeScale = 1;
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
      if (this.touch) return; // touch look comes from TouchControls
      const s = EXPLORER_CONFIG.lookSensitivity;
      this.look(e.movementX * s, e.movementY * s);
    });
    dom.addEventListener(
      'wheel',
      (e) => {
        if (!this.freeLook) return;
        e.preventDefault();
        const f = EXPLORER_CONFIG.freeLook;
        this.orbit.distance = THREE.MathUtils.clamp(this.orbit.distance * Math.exp(e.deltaY * f.zoomStep), f.minDistance, f.maxDistance);
      },
      { passive: false },
    );
    addEventListener('keydown', (e) => this.onKey(e, true));
    addEventListener('keyup', (e) => this.onKey(e, false));
    addEventListener('blur', () => this.keys.clear());
  }

  // Turn the view by (dx, dy) radians: aim, or the orbit in free look.
  look(dx, dy) {
    if (!this.locked || this.mode === 'overview') return;
    if (this.freeLook) {
      this.orbit.yaw -= dx;
      this.orbit.pitch = THREE.MathUtils.clamp(this.orbit.pitch - dy, -1.45, 1.3);
      return;
    }
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
  }

  start() {
    if (this.locked) return;
    if (this.touch) {
      // Phones: no pointer lock; go fullscreen in landscape where allowed.
      const el = document.documentElement;
      try {
        const fs = el.requestFullscreen?.({ navigationUI: 'hide' });
        fs?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
      } catch {}
      this.setActive(true);
      return;
    }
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
      // First click: spawn the player on the Blue deck.
      this.teleport(this.arena.spawns.blue[0]);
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
    if (down && ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'AltLeft'].includes(e.code)) e.preventDefault();
    if (!down && e.code === 'AltLeft') e.preventDefault(); // keep the browser menu bar from taking focus
    const wasFree = this.freeLook;
    if (down) this.keys.add(e.code);
    else this.keys.delete(e.code);
    if (!wasFree && this.freeLook) this.startFreeLook();
    if (!down || e.repeat) return;
    if (e.code === 'Space') this.jumpQueued = true;
    if (e.code === 'KeyQ') this.dashQueued = true;
    if (e.code === 'KeyV' && this.mode === 'walk') {
      const was = this.freeLook;
      this.freeLookToggle = !this.freeLookToggle;
      if (!was && this.freeLook) this.startFreeLook();
      this.onChange();
    }
    if (e.code === 'KeyT') {
      this.timeScale = this.timeScale === 1 ? EXPLORER_CONFIG.slowMotion : 1;
      this.onChange();
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      // Double-tap a direction to dash that way.
      const now = e.timeStamp / 1000; // event time, not handling time (a slow frame must not break a tap)
      const tapWindow = this.movement.config.dash.doubleTapWindow;
      if (this.lastTap.code === e.code && now - this.lastTap.time < tapWindow) {
        this.dashQueued = true;
        this.lastTap.code = null;
      } else this.lastTap = { code: e.code, time: now };
    }
    if (e.code === 'KeyF') this.setMode(this.mode === 'walk' ? 'fly' : 'walk');
    if (e.code === 'KeyO') this.setMode('overview');
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      const cp = this.arena.checkpoints[Number(digit[1]) - 1];
      if (cp) this.teleport(cp);
    }
    if (e.code === 'KeyM') this.onSwitchMap?.();
  }

  setMode(mode) {
    if (!MODES.includes(mode) || mode === this.mode) return;
    if (this.mode === 'overview') {
      // Leave the orbit from where the camera currently is.
      this.position.copy(this.camera.position);
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    } else if (this.mode === 'walk' && mode === 'fly') {
      // Detach the fly camera from wherever the third-person camera was.
      this.position.copy(this.camera.position);
    } else if (this.mode === 'fly' && mode === 'walk') {
      this.onTeleport?.();
    }
    this.movement.reset(this.position);
    this.mode = mode;
    this.onChange();
  }

  teleport(spawn) {
    if (this.mode === 'overview') this.setMode('walk');
    this.position.copy(spawn.position);
    if (this.mode === 'fly') this.position.y += EXPLORER_CONFIG.walk.eyeHeight;
    this.yaw = spawn.yaw;
    this.pitch = -0.1;
    this.movement.reset(this.position);
    this.onTeleport?.();
  }

  // Free look is on while toggled with V or while Left Alt is held (walk mode only).
  get freeLook() {
    return this.mode === 'walk' && (this.freeLookToggle || this.keys.has('AltLeft'));
  }

  // Start orbiting from where the shoulder camera is looking.
  startFreeLook() {
    this.orbit.yaw = this.yaw;
    this.orbit.pitch = THREE.MathUtils.clamp(this.pitch - 0.15, -1.45, 1.3);
  }

  // Swap in another map: physics, spawn and checkpoints follow it.
  setArena(arena) {
    this.arena = arena;
    this.movement.arena = arena;
    if (this.mode === 'overview') return;
    this.teleport(arena.spawns.blue[0]);
  }

  get grounded() {
    return this.movement.grounded;
  }

  wishDir() {
    const k = this.keys;
    let f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    let r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    if (this.touch && this.touch.move.mag > 0) {
      f = this.touch.move.y;
      r = this.touch.move.x;
    }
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
    if (this.mode === 'walk') return; // third-person camera takes over
    this.camera.position.copy(this.position);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  updateOverview(dt) {
    const o = EXPLORER_CONFIG.overview;
    const v = this.arena.overview;
    this.overviewAngle += dt * o.speed;
    this.camera.position.set(v.center.x + Math.cos(this.overviewAngle) * v.radius, v.height, v.center.z + Math.sin(this.overviewAngle) * v.radius * 0.8);
    this.camera.lookAt(v.center);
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
    this.movement.step(dt, {
      wish: this.wishDir(),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || !!this.touch?.sprint,
      walk: this.keys.has('KeyC') || !!this.touch?.walk,
      jumpHeld: this.keys.has('Space') || !!this.touch?.jumpHeld,
      jumpPressed: this.jumpQueued,
      dashPressed: this.dashQueued,
      facing: new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)),
    });
    this.jumpQueued = false;
    this.dashQueued = false;
    if (this.position.y < -30) this.teleport(this.arena.spawns.blue[0]);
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
