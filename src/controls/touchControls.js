// Touch controls for phones and tablets. Turns touches into the same input
// the keyboard and mouse give the Explorer, so movement, camera and
// animation code are unchanged:
//   left half of the screen  floating move stick (push to the edge to sprint,
//                            a light touch walks)
//   right half               drag to look (or to orbit while free look is on)
//   buttons                  Jump (also vault / mantle / wall kick), Dash,
//                            Free look, Map, Restart
// Only created on touch devices; desktop input is untouched.

export const TOUCH_CONFIG = {
  lookSensitivity: 0.0055, // radians per pixel of drag
  stickRadius: 60, // px the stick knob can travel
  deadZone: 0.12, // share of stickRadius ignored
  walkBelow: 0.45, // stick push below this walks
  sprintAbove: 0.92, // stick push above this sprints
};

export const isTouchDevice = () =>
  typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;

export class TouchControls {
  constructor(explorer) {
    this.explorer = explorer;
    this.move = { x: 0, y: 0, mag: 0 }; // x right, y forward, mag 0..1
    this.stickId = null;
    this.lookId = null;
    this.lookLast = { x: 0, y: 0 };
    this.jumpHeld = false;
    this.build();
  }

  build() {
    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="t-zone t-left"></div>
      <div class="t-zone t-right"></div>
      <div class="t-stick"><div class="t-knob"></div></div>
      <button class="t-btn t-jump" aria-label="Jump">JUMP</button>
      <button class="t-btn t-dash" aria-label="Dash">DASH</button>
      <div class="t-top">
        <button class="t-small t-free" aria-label="Free look">👁</button>
        <button class="t-small t-reset" aria-label="Restart">⟲</button>
        <button class="t-small t-map" aria-label="Switch map">MAP</button>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add('touch');
    this.root = root;
    this.stick = root.querySelector('.t-stick');
    this.knob = root.querySelector('.t-knob');

    const left = root.querySelector('.t-left');
    const right = root.querySelector('.t-right');
    const opts = { passive: false };
    left.addEventListener('touchstart', (e) => this.stickStart(e), opts);
    right.addEventListener('touchstart', (e) => this.lookStart(e), opts);
    addEventListener('touchmove', (e) => this.onMove(e), opts);
    addEventListener('touchend', (e) => this.onEnd(e), opts);
    addEventListener('touchcancel', (e) => this.onEnd(e), opts);

    const ex = this.explorer;
    this.button('.t-jump', () => {
      ex.jumpQueued = true;
      this.jumpHeld = true;
    }, () => (this.jumpHeld = false));
    this.button('.t-dash', () => (ex.dashQueued = true));
    this.button('.t-free', () => {
      const was = ex.freeLook;
      ex.freeLookToggle = !ex.freeLookToggle;
      if (!was && ex.freeLook) ex.startFreeLook();
      root.querySelector('.t-free').classList.toggle('on', ex.freeLookToggle);
    });
    this.button('.t-reset', () => ex.teleport(ex.arena.checkpoints[0]));
    this.button('.t-map', () => ex.onSwitchMap?.());
  }

  button(sel, down, up) {
    const el = this.root.querySelector(sel);
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('down');
      down();
    }, { passive: false });
    const release = (e) => {
      e.preventDefault();
      el.classList.remove('down');
      up?.();
    };
    el.addEventListener('touchend', release, { passive: false });
    el.addEventListener('touchcancel', release, { passive: false });
  }

  stickStart(e) {
    e.preventDefault();
    if (this.stickId !== null) return;
    const t = e.changedTouches[0];
    this.stickId = t.identifier;
    this.origin = { x: t.clientX, y: t.clientY };
    this.stick.style.left = `${t.clientX}px`;
    this.stick.style.top = `${t.clientY}px`;
    this.stick.classList.add('active');
    this.setKnob(0, 0);
  }

  lookStart(e) {
    e.preventDefault();
    if (this.lookId !== null) return;
    const t = e.changedTouches[0];
    this.lookId = t.identifier;
    this.lookLast = { x: t.clientX, y: t.clientY };
  }

  onMove(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === this.stickId) {
        e.preventDefault();
        this.setKnob(t.clientX - this.origin.x, t.clientY - this.origin.y);
      } else if (t.identifier === this.lookId) {
        e.preventDefault();
        const s = TOUCH_CONFIG.lookSensitivity;
        this.explorer.look((t.clientX - this.lookLast.x) * s, (t.clientY - this.lookLast.y) * s);
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }
  }

  onEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === this.stickId) {
        this.stickId = null;
        this.stick.classList.remove('active');
        this.move = { x: 0, y: 0, mag: 0 };
      } else if (t.identifier === this.lookId) this.lookId = null;
    }
  }

  setKnob(dx, dy) {
    const R = TOUCH_CONFIG.stickRadius;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx *= R / len;
      dy *= R / len;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let mag = Math.min(1, len / R);
    mag = mag < TOUCH_CONFIG.deadZone ? 0 : (mag - TOUCH_CONFIG.deadZone) / (1 - TOUCH_CONFIG.deadZone);
    const l = Math.hypot(dx, dy) || 1;
    this.move = { x: (dx / l) * mag, y: (-dy / l) * mag, mag };
    this.stick.classList.toggle('sprint', mag >= TOUCH_CONFIG.sprintAbove);
  }

  get sprint() {
    return this.move.mag >= TOUCH_CONFIG.sprintAbove;
  }

  get walk() {
    return this.move.mag > 0 && this.move.mag < TOUCH_CONFIG.walkBelow;
  }
}
