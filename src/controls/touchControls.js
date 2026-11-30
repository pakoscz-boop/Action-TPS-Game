// On-screen touch controls for phones and tablets.
//
// This file only turns fingers into the same input the keyboard and mouse
// produce: it writes to explorer.virtual (stick, sprint, held jump) and calls
// explorer.pressJump(), pressDash() and look(). The movement controller never
// knows whether a touch or a key drove it, so the physics are identical.
//
// Every finger is tracked on its own (pointer events, by pointerId), so you
// can move with one thumb while the other looks, jumps and dashes.
//
// Layout and feel are all in TOUCH_CONFIG.

export const TOUCH_CONFIG = {
  // 'auto' shows the controls on touch screens only. The URL can override it:
  // ?touch=1 forces them on (handy for testing on a desktop), ?touch=0 off.
  enabled: 'auto',
  scale: 1, // size multiplier for every on-screen control
  opacity: 0.55, // resting opacity of the controls
  fullscreenOnStart: true, // ask for fullscreen when play starts (ignored where unsupported)

  stick: {
    zone: 0.42, // left share of the screen where a finger grabs the move stick
    radius: 64, // px: knob travel at full deflection
    home: { left: 120, bottom: 120 }, // px: where the stick rests when untouched
    floating: true, // the stick centers on wherever the thumb lands
    deadzone: 0.15, // share of radius ignored around the center
    walkBelow: 0.45, // below this deflection you walk (like holding C)
    sprintAbove: 0.92, // at or past this deflection you sprint (like holding Shift)
    autoSprint: true, // false: only the Sprint button sprints
    // Flick the stick twice in the same direction to dash, like double-tapping
    // a direction key. Uses dash.doubleTapWindow from movementConfig.js.
    flickDash: true,
    flickOut: 0.85, // a flick counts once deflection passes this...
    flickReset: 0.3, // ...after having come back under this
    flickSameDir: 0.7, // dot product between the two flicks' directions
  },

  look: {
    sensitivity: 0.0055, // radians per screen pixel dragged
    invertY: false,
  },

  // Action buttons. Position is from the bottom-right corner, in px.
  // lookDrag: a finger that starts on this button also turns the camera when
  // it slides, so one thumb can jump and aim at the same time.
  buttons: [
    { action: 'jump', label: 'JUMP', right: 40, bottom: 56, size: 92, lookDrag: true },
    { action: 'dash', label: 'DASH', right: 150, bottom: 36, size: 72, lookDrag: true },
    { action: 'sprint', label: 'RUN', right: 46, bottom: 166, size: 62, toggle: true },
  ],

  // Small buttons along the top-right edge.
  menu: [
    { action: 'pause', label: '❚❚' },
    { action: 'respawn', label: '⟲' },
  ],
};

export function touchControlsWanted() {
  const param = new URLSearchParams(location.search).get('touch');
  if (param === '1') return true;
  if (param === '0') return false;
  if (TOUCH_CONFIG.enabled !== 'auto') return !!TOUCH_CONFIG.enabled;
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

export class TouchControls {
  constructor(explorer, actions = {}) {
    this.explorer = explorer;
    this.actions = actions; // { pause, respawn } callbacks
    this.fingers = new Map(); // pointerId -> finger state
    this.stickFinger = null;
    this.sprintLock = false;
    this.flick = { armed: true, time: -1, x: 0, y: 0 };
    this.mouseDrives = new URLSearchParams(location.search).get('touch') === '1';
    this.buildDom();
    document.body.classList.add('touch');
  }

  buildDom() {
    const C = TOUCH_CONFIG;
    const s = C.scale;
    const layer = document.createElement('div');
    layer.id = 'touch-layer';
    layer.style.setProperty('--touch-opacity', C.opacity);

    // Move stick.
    const stick = document.createElement('div');
    stick.className = 'touch-stick';
    stick.innerHTML = '<div class="touch-knob"></div>';
    const r = C.stick.radius * s;
    stick.style.width = stick.style.height = `${r * 2}px`;
    layer.appendChild(stick);
    this.stick = stick;
    this.knob = stick.firstChild;
    this.knob.style.width = this.knob.style.height = `${r * 0.9}px`;
    this.placeStick(C.stick.home.left * s, innerHeight - C.stick.home.bottom * s);

    // Action buttons.
    this.buttons = {};
    for (const b of C.buttons) {
      const el = document.createElement('div');
      el.className = `touch-btn touch-${b.action}`;
      el.dataset.action = b.action;
      el.textContent = b.label;
      Object.assign(el.style, {
        right: `${b.right * s}px`,
        bottom: `${b.bottom * s}px`,
        width: `${b.size * s}px`,
        height: `${b.size * s}px`,
        fontSize: `${Math.round(b.size * s * 0.2)}px`,
      });
      layer.appendChild(el);
      this.buttons[b.action] = { def: b, el };
    }

    // Menu buttons.
    const menu = document.createElement('div');
    menu.className = 'touch-menu';
    for (const m of C.menu) {
      const el = document.createElement('div');
      el.className = 'touch-menu-btn';
      el.dataset.action = m.action;
      el.textContent = m.label;
      menu.appendChild(el);
    }
    layer.appendChild(menu);

    document.body.appendChild(layer);
    this.layer = layer;

    // Stop the browser from scrolling, zooming, or synthesizing mouse events
    // (which would also drive the mouse look) from these touches.
    const block = (e) => e.cancelable && e.preventDefault();
    for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart']) layer.addEventListener(type, block, { passive: false });
    layer.addEventListener('contextmenu', block);
    layer.addEventListener('pointerdown', (e) => this.onDown(e));
    layer.addEventListener('pointermove', (e) => this.onMove(e));
    layer.addEventListener('pointerup', (e) => this.onUp(e));
    layer.addEventListener('pointercancel', (e) => this.onUp(e));
    addEventListener('resize', () => !this.stickFinger && this.resetStick());
  }

  placeStick(x, y) {
    this.stickCenter = { x, y };
    this.stick.style.left = `${x}px`;
    this.stick.style.top = `${y}px`;
  }

  resetStick() {
    const C = TOUCH_CONFIG;
    this.placeStick(C.stick.home.left * C.scale, innerHeight - C.stick.home.bottom * C.scale);
    this.knob.style.transform = 'translate(-50%, -50%)';
    this.stick.classList.remove('active');
  }

  onDown(e) {
    // A real mouse keeps the desktop controls, unless ?touch=1 forced the
    // touch layout on (so it can be tried with a mouse).
    if (e.pointerType === 'mouse' && !this.mouseDrives) return;
    try {
      this.layer.setPointerCapture(e.pointerId);
    } catch {
      /* finger already gone */
    }
    const target = e.target.closest('[data-action]');
    const finger = { x: e.clientX, y: e.clientY, role: 'look', action: null, lookDrag: true };

    if (target) {
      const action = target.dataset.action;
      finger.role = 'button';
      finger.action = action;
      finger.el = target;
      const def = this.buttons[action]?.def;
      finger.lookDrag = !!def?.lookDrag;
      target.classList.add('pressed');
      this.buttonDown(action, def);
    } else if (!this.stickFinger && e.clientX < innerWidth * TOUCH_CONFIG.stick.zone) {
      finger.role = 'stick';
      this.stickFinger = e.pointerId;
      if (TOUCH_CONFIG.stick.floating) this.placeStick(e.clientX, e.clientY);
      this.stick.classList.add('active');
      this.updateStick(e.clientX, e.clientY, e.timeStamp);
    }
    this.fingers.set(e.pointerId, finger);
  }

  onMove(e) {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    // Coalesced events give every sample between frames, so fast swipes
    // turn by the full distance even when the frame rate dips.
    const samples = e.getCoalescedEvents?.() ?? [];
    const last = samples.length ? samples[samples.length - 1] : e;
    if (finger.role === 'stick') {
      // Walk every sample, not just the last: a quick double flick can fall
      // entirely between two frames.
      for (const ev of samples.length ? samples : [e]) this.updateStick(ev.clientX, ev.clientY, ev.timeStamp || e.timeStamp);
    } else if (finger.lookDrag) {
      const s = TOUCH_CONFIG.look.sensitivity;
      const dx = last.clientX - finger.x;
      const dy = last.clientY - finger.y;
      this.explorer.look(dx * s, dy * s * (TOUCH_CONFIG.look.invertY ? -1 : 1));
    }
    finger.x = last.clientX;
    finger.y = last.clientY;
  }

  onUp(e) {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    this.fingers.delete(e.pointerId);
    if (finger.role === 'stick') {
      this.stickFinger = null;
      this.explorer.virtual.moveX = 0;
      this.explorer.virtual.moveY = 0;
      this.explorer.virtual.walk = false;
      this.explorer.virtual.sprint = this.sprintLock;
      this.flick.armed = true;
      this.resetStick();
    } else if (finger.role === 'button') {
      finger.el.classList.remove('pressed');
      this.buttonUp(finger.action);
    }
  }

  updateStick(x, y, timeStamp) {
    const S = TOUCH_CONFIG.stick;
    const radius = S.radius * TOUCH_CONFIG.scale;
    let dx = (x - this.stickCenter.x) / radius;
    let dy = (y - this.stickCenter.y) / radius;
    let len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
      len = 1;
    }
    this.knob.style.transform = `translate(calc(-50% + ${dx * radius}px), calc(-50% + ${dy * radius}px))`;

    const v = this.explorer.virtual;
    if (len < S.deadzone) {
      v.moveX = 0;
      v.moveY = 0;
    } else {
      v.moveX = dx;
      v.moveY = -dy; // screen down is backward
    }
    v.walk = len >= S.deadzone && len < S.walkBelow;
    v.sprint = this.sprintLock || (S.autoSprint && len >= S.sprintAbove);

    if (S.flickDash) this.checkFlick(dx, dy, len, timeStamp / 1000);
  }

  // Two quick flicks the same way = dash, the stick version of a double tap.
  checkFlick(dx, dy, len, now) {
    const S = TOUCH_CONFIG.stick;
    const f = this.flick;
    if (len < S.flickReset) {
      f.armed = true;
      return;
    }
    if (!f.armed || len < S.flickOut) return;
    f.armed = false;
    const window = this.explorer.movement.config.dash.doubleTapWindow;
    const same = dx * f.x + dy * f.y >= S.flickSameDir;
    if (f.time >= 0 && now - f.time < window && same) {
      this.explorer.pressDash();
      f.time = -1;
    } else {
      f.time = now;
      f.x = dx / len;
      f.y = dy / len;
    }
  }

  buttonDown(action, def) {
    const v = this.explorer.virtual;
    if (action === 'jump') {
      v.jumpHeld = true;
      this.explorer.pressJump();
    } else if (action === 'dash') {
      this.explorer.pressDash();
    } else if (action === 'sprint' && def?.toggle) {
      this.sprintLock = !this.sprintLock;
      this.buttons.sprint.el.classList.toggle('on', this.sprintLock);
      v.sprint = this.sprintLock || (this.stickFinger !== null && v.sprint);
    } else if (action === 'sprint') {
      v.sprint = true;
    } else {
      this.actions[action]?.();
    }
  }

  buttonUp(action) {
    const v = this.explorer.virtual;
    if (action === 'jump') v.jumpHeld = false;
    if (action === 'sprint' && !this.buttons.sprint?.def.toggle) v.sprint = false;
  }

  // Drop every finger (pausing, losing focus).
  release() {
    for (const [, finger] of this.fingers) finger.el?.classList.remove('pressed');
    this.fingers.clear();
    this.stickFinger = null;
    const v = this.explorer.virtual;
    Object.assign(v, { moveX: 0, moveY: 0, walk: false, jumpHeld: false, sprint: this.sprintLock });
    this.resetStick();
  }
}
