import * as THREE from 'three';

// Visual-only secondary motion and particles for the character. Nothing here
// affects gameplay.

const GRAVITY = new THREE.Vector3(0, -9.8, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const anchorStep = new THREE.Vector3();
const bodyVel = new THREE.Vector3();
const force = new THREE.Vector3();

function scarfTexture(teamColor) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f3f4f8';
  g.fillRect(0, 0, 16, 256);
  g.fillStyle = `#${teamColor.getHexString()}`;
  g.fillRect(0, 200, 16, 14);
  g.fillRect(0, 222, 16, 34);
  g.fillStyle = 'rgba(0, 0, 0, 0.08)';
  g.fillRect(0, 0, 2, 256);
  g.fillRect(14, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One cloth ribbon simulated as a verlet chain hanging from an anchor.
class Ribbon {
  constructor(material, segments, segLength, width) {
    this.n = segments + 1;
    this.segLength = segLength;
    this.width = width;
    this.points = Array.from({ length: this.n }, () => new THREE.Vector3());
    this.prev = Array.from({ length: this.n }, () => new THREE.Vector3());
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(this.n * 2 * 3);
    const uv = new Float32Array(this.n * 2 * 2);
    const idx = [];
    for (let i = 0; i < this.n; i++) {
      uv.set([0, i / (this.n - 1), 1, i / (this.n - 1)], i * 4);
      if (i < this.n - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.initialized = false;
  }

  reset(anchor, back) {
    for (let i = 0; i < this.n; i++) {
      this.points[i].copy(anchor).addScaledVector(back, i * this.segLength * 0.3).y -= i * this.segLength * 0.95;
      this.prev[i].copy(this.points[i]);
    }
    this.initialized = true;
  }

  // forward/right: the character's facing axes in world space.
  step(dt, anchor, forward, right, time) {
    if (!this.initialized || this.points[0].distanceToSquared(anchor) > 4) this.reset(anchor, tmp2.copy(forward).negate());
    const P = this.points;
    P[0].copy(anchor);
    this.prev[0].copy(anchor);
    for (let i = 1; i < this.n; i++) {
      const p = P[i];
      tmp.copy(p).sub(this.prev[i]).multiplyScalar(0.975); // air drag
      if (tmp.lengthSq() > 0.0036) tmp.setLength(0.06); // no whip-cracking on sudden moves
      this.prev[i].copy(p);
      p.add(tmp).addScaledVector(GRAVITY, dt * dt);
      // A little flutter toward the tips.
      const f = (i / this.n) * 0.0006 * Math.sin(time * 11 + i * 0.9);
      p.addScaledVector(right, f);
    }
    for (let k = 0; k < 6; k++) {
      for (let i = 1; i < this.n; i++) {
        const a = P[i - 1];
        const b = P[i];
        tmp.copy(b).sub(a);
        const d = tmp.length() || 1e-6;
        const diff = (d - this.segLength) / d;
        if (i === 1) b.addScaledVector(tmp, -diff);
        else {
          a.addScaledVector(tmp, diff * 0.5);
          b.addScaledVector(tmp, -diff * 0.5);
        }
      }
      // Keep the cloth behind the back instead of passing through the body.
      for (let i = 1; i < this.n; i++) {
        tmp.copy(P[i]).sub(anchor);
        const ahead = tmp.dot(forward);
        if (tmp.y > -0.85 && ahead > -0.1) P[i].addScaledVector(forward, -(ahead + 0.1));
      }
    }
    // Final follow-the-leader pass: the cloth can never stretch, even after a
    // long frame.
    for (let i = 1; i < this.n; i++) {
      tmp.copy(P[i]).sub(P[i - 1]);
      const d = tmp.length();
      if (d > this.segLength) {
        P[i].copy(P[i - 1]).addScaledVector(tmp, this.segLength / d);
        this.prev[i].addScaledVector(tmp, this.segLength / d - 1);
      }
    }
  }

  writeGeometry(right) {
    const pos = this.mesh.geometry.attributes.position;
    for (let i = 0; i < this.n; i++) {
      const w = this.width * (i === this.n - 1 ? 1.15 : 1) * 0.5;
      const p = this.points[i];
      pos.setXYZ(i * 2, p.x - right.x * w, p.y - right.y * w, p.z - right.z * w);
      pos.setXYZ(i * 2 + 1, p.x + right.x * w, p.y + right.y * w, p.z + right.z * w);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }
}

// Two scarf tails trailing from the back of the neck.
export class Scarf {
  constructor(anchorObject, teamColor) {
    this.anchorObject = anchorObject;
    const material = new THREE.MeshPhysicalMaterial({
      map: scarfTexture(teamColor),
      roughness: 0.85,
      sheen: 0.6,
      sheenRoughness: 0.7,
      side: THREE.DoubleSide,
    });
    this.tails = [
      { ribbon: new Ribbon(material, 12, 0.08, 0.1), offset: -0.035 },
      { ribbon: new Ribbon(material, 10, 0.08, 0.09), offset: 0.04 },
    ];
    this.group = new THREE.Group();
    for (const t of this.tails) this.group.add(t.ribbon.mesh);
    this.anchor = new THREE.Vector3();
    this.tailAnchor = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
  }

  update(dt, facing, time) {
    this.forward.set(-Math.sin(facing), 0, -Math.cos(facing));
    this.right.set(Math.cos(facing), 0, -Math.sin(facing));
    this.anchorObject.getWorldPosition(this.anchor);
    // Fixed ~120 Hz substeps (capped), so the cloth behaves the same at low frame rates.
    const steps = Math.min(12, Math.max(1, Math.ceil(dt / (1 / 120))));
    for (const t of this.tails) {
      this.tailAnchor.copy(this.anchor).addScaledVector(this.right, t.offset);
      for (let s = 0; s < steps; s++) t.ribbon.step(dt / steps, this.tailAnchor, this.forward, this.right, time);
      t.ribbon.writeGeometry(this.right);
    }
  }
}

// The coat's skirt: a cloth grid hanging from a ring at the waist, open at
// the front like a long kimono coat. Verlet particles with structural and
// bend constraints, a gentle pull back toward the coat's A-line shape (so it
// reads as heavy fabric, not a limp sheet), and collisions against the legs
// so strides push it open. World space; visual only.
export class CoatCloth {
  constructor(anchor, legs, material, { rows = 9, cols = 26, length = 0.8, rx = 0.16, rz = 0.135, flare = 0.55 } = {}) {
    this.anchor = anchor; // Object3D at the waist ring (hips space)
    this.legs = legs; // [{ hip, knee, ankle }] joint objects
    this.rows = rows;
    this.cols = cols;
    this.length = length;
    // Rest shape in anchor space: an A-line skirt with a front opening
    // whose two edges overlap a little.
    const gapStart = -Math.PI / 2 + 0.06; // just right of front center
    const span = Math.PI * 2 + 0.1; // wraps around past the front: overlap
    this.rest = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const k = 1 + flare * v * v;
      for (let c = 0; c < cols; c++) {
        const a = gapStart + (c / (cols - 1)) * span;
        const lay = c === cols - 1 || c > cols - 3 ? 0.008 : 0; // the overlapping flap sits outside
        this.rest.push(new THREE.Vector3(Math.cos(a) * (rx * k + lay), -v * length, Math.sin(a) * (rz * k + lay)));
      }
    }
    const n = this.rest.length;
    this.p = Array.from({ length: n }, () => new THREE.Vector3());
    this.prev = Array.from({ length: n }, () => new THREE.Vector3());
    this.target = Array.from({ length: n }, () => new THREE.Vector3());
    // Constraints: [i, j, rest length, stiffness].
    this.cons = [];
    const id = (r, c) => r * cols + c;
    const link = (i, j, k) => this.cons.push([i, j, this.rest[i].distanceTo(this.rest[j]), k]);
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c < cols - 1) link(id(r, c), id(r, c + 1), 0.9);
        if (r < rows) link(id(r, c), id(r + 1, c), 1);
        if (r < rows - 1) link(id(r, c), id(r + 2, c), 0.35); // bend stiffness
        if (r < rows && c < cols - 1) link(id(r, c), id(r + 1, c + 1), 0.4); // shear
        if (r < rows && c > 0) link(id(r, c), id(r + 1, c - 1), 0.4);
      }
    }
    // Geometry.
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const uv = new Float32Array(n * 2);
    const idx = [];
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < cols; c++) {
        uv.set([(c / (cols - 1)) * 3, 1 - r / rows], id(r, c) * 2);
        if (r < rows && c < cols - 1) {
          const a = id(r, c);
          const b = id(r, c + 1);
          const d = id(r + 1, c);
          const e = id(r + 1, c + 1);
          idx.push(a, d, b, b, d, e);
        }
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.ready = false;
    this.capsules = legs.flatMap(() => [{ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.085 }, { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.07 }]);
    this.hipCenter = new THREE.Vector3();
    this.prevHip = new THREE.Vector3();
    this.bodyVel = new THREE.Vector3();
    this.bodyAcc = new THREE.Vector3();
    this.hipReady = false;
  }

  update(dt) {
    const m = this.anchor.matrixWorld;
    for (let i = 0; i < this.rest.length; i++) this.target[i].copy(this.rest[i]).applyMatrix4(m);
    const cols = this.cols;
    if (!this.ready || this.p[0].distanceToSquared(this.target[0]) > 4) {
      for (let i = 0; i < this.p.length; i++) {
        this.p[i].copy(this.target[i]);
        this.prev[i].copy(this.target[i]);
      }
      this.ready = true;
      this.hipReady = false; // teleport: don't carry the cloth by the jump
    }
    // Leg capsules in world space.
    this.legs.forEach((leg, i) => {
      const [thigh, shin] = [this.capsules[i * 2], this.capsules[i * 2 + 1]];
      leg.hip.getWorldPosition(thigh.a);
      leg.knee.getWorldPosition(thigh.b);
      shin.a.copy(thigh.b);
      leg.ankle.getWorldPosition(shin.b);
    });
    this.prevHip.copy(this.hipCenter);
    this.anchor.getWorldPosition(this.hipCenter);
    if (!this.hipReady) {
      this.prevHip.copy(this.hipCenter);
      this.hipReady = true;
    }
    // Carry the whole cloth with the body (so it can never be left behind,
    // whatever the speed or frame rate), then simulate only the motion
    // relative to the body: swing, gravity, and air drag that blows the
    // skirt back in proportion to body speed.
    anchorStep.subVectors(this.hipCenter, this.prevHip);
    for (let i = cols; i < this.p.length; i++) {
      this.p[i].add(anchorStep);
      this.prev[i].add(anchorStep);
    }
    if (dt > 0) {
      bodyVel.copy(anchorStep).divideScalar(dt);
      this.bodyAcc.subVectors(bodyVel, this.bodyVel).divideScalar(dt).clampLength(0, 60);
      this.bodyVel.lerp(bodyVel, 1 - Math.exp(-20 * dt));
    }
    // Relative force: gravity, drag against body velocity, inertia against acceleration.
    force.copy(GRAVITY).addScaledVector(this.bodyVel, -1.1).addScaledVector(this.bodyAcc, -0.08);

    // Fixed ~120 Hz substeps (capped), so the cloth behaves the same at low frame rates.
    const steps = Math.min(12, Math.max(1, Math.ceil(dt / (1 / 120))));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (let i = cols; i < this.p.length; i++) {
        const p = this.p[i];
        tmp.copy(p).sub(this.prev[i]).multiplyScalar(0.96); // relative swing, damped
        if (tmp.lengthSq() > 0.0016) tmp.setLength(0.04);
        this.prev[i].copy(p);
        p.add(tmp).addScaledVector(force, h * h);
        // Heavy fabric: ease back toward the coat's shape.
        const row = Math.floor(i / cols) / this.rows;
        p.lerp(this.target[i], 0.012 + 0.03 * (1 - row));
      }
      for (let c = 0; c < cols; c++) {
        this.p[c].copy(this.target[c]);
        this.prev[c].copy(this.target[c]);
      }
      for (let it = 0; it < 4; it++) {
        for (const [i, j, len, k] of this.cons) {
          const a = this.p[i];
          const b = this.p[j];
          tmp.subVectors(b, a);
          const d = tmp.length() || 1e-6;
          const diff = ((d - len) / d) * k;
          const pinnedA = i < cols;
          const pinnedB = j < cols;
          if (pinnedA && pinnedB) continue;
          if (pinnedA) b.addScaledVector(tmp, -diff);
          else if (pinnedB) a.addScaledVector(tmp, diff);
          else {
            a.addScaledVector(tmp, diff * 0.5);
            b.addScaledVector(tmp, -diff * 0.5);
          }
        }
        this.collide();
      }
    }
    this.writeGeometry();
  }

  collide() {
    for (let i = this.cols; i < this.p.length; i++) {
      const p = this.p[i];
      for (const cap of this.capsules) {
        tmp.subVectors(cap.b, cap.a);
        const len2 = tmp.lengthSq() || 1e-6;
        const t = THREE.MathUtils.clamp(tmp2.subVectors(p, cap.a).dot(tmp) / len2, 0, 1);
        tmp2.copy(cap.a).addScaledVector(tmp, t);
        tmp2.subVectors(p, tmp2);
        const d = tmp2.length();
        if (d < cap.r && d > 1e-6) p.addScaledVector(tmp2, (cap.r - d) / d);
      }
    }
  }

  writeGeometry() {
    const pos = this.mesh.geometry.attributes.position;
    for (let i = 0; i < this.p.length; i++) pos.setXYZ(i, this.p[i].x, this.p[i].y, this.p[i].z);
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Soft dust puffs for landings, vaults and hard footfalls.
export class Dust {
  constructor(count = 48) {
    this.group = new THREE.Group();
    const tex = puffTexture();
    this.particles = Array.from({ length: count }, () => {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, color: '#e3e6ec', transparent: true, depthWrite: false, opacity: 0 }),
      );
      sprite.visible = false;
      sprite.raycast = () => {};
      this.group.add(sprite);
      return { sprite, vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1 };
    });
    this.next = 0;
  }

  // Ring of puffs around `pos` moving outward at `speed`.
  emit(pos, count, speed, size, up = 0.4) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.next];
      this.next = (this.next + 1) % this.particles.length;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      p.sprite.position.set(pos.x + Math.cos(a) * 0.2, pos.y + 0.08, pos.z + Math.sin(a) * 0.2);
      p.vel.set(Math.cos(a) * speed * (0.7 + Math.random() * 0.6), up * (0.5 + Math.random()), Math.sin(a) * speed * (0.7 + Math.random() * 0.6));
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.3;
      p.size = size * (0.8 + Math.random() * 0.4);
      p.sprite.visible = true;
    }
  }

  update(dt) {
    for (const p of this.particles) {
      if (!p.sprite.visible) continue;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) {
        p.sprite.visible = false;
        continue;
      }
      p.vel.multiplyScalar(Math.exp(-4 * dt));
      p.sprite.position.addScaledVector(p.vel, dt);
      const s = p.size * (0.5 + t * 1.2);
      p.sprite.scale.set(s, s, s);
      p.sprite.material.opacity = 0.55 * (1 - t) * Math.min(1, t * 8);
    }
  }
}

// Dash trail: a few thin, faint team-colored streaks left at shoulder,
// waist and knee height during a dash, fading over `life`. Purely cosmetic
// and kept subtle: speed lines, not a wall of color.
export class DashTrail {
  constructor(color, segments = 20) {
    this.n = segments;
    this.bands = [[1.32, 1.36], [0.98, 1.03], [0.55, 0.585]]; // heights above the feet (m)
    this.points = []; // { p: Vector3 (feet), age }
    const nb = this.bands.length;
    this.pos = new Float32Array(nb * segments * 2 * 3);
    this.col = new Float32Array(nb * segments * 2 * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const idx = [];
    for (let b = 0; b < nb; b++) {
      for (let i = 0; i < segments - 1; i++) {
        const a = (b * segments + i) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.color = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45);
    this.life = 0.2; // s a trail point lasts
    this.opacity = 0.55;
  }

  // emitting: add a point at the body (feet position) this frame.
  update(dt, emitting, feet) {
    for (const p of this.points) p.age += dt;
    while (this.points.length && this.points[0].age > this.life) this.points.shift();
    if (emitting) {
      this.points.push({ p: feet.clone(), age: 0 });
      if (this.points.length > this.n) this.points.shift();
    }
    const m = this.points.length;
    this.mesh.visible = m >= 2;
    if (m < 2) return;
    const c = this.color;
    this.bands.forEach(([lo, hi], b) => {
      for (let i = 0; i < this.n; i++) {
        const k = Math.min(i, m - 1);
        const { p, age } = this.points[k];
        // Fades with age and toward the old end; thins to a point there.
        const along = k / (m - 1);
        const fade = i < m ? Math.max(0, 1 - age / this.life) * along : 0;
        const mid = (lo + hi) / 2;
        const half = ((hi - lo) / 2) * (0.3 + 0.7 * along);
        const o = (b * this.n + i) * 2;
        this.pos.set([p.x, p.y + mid - half, p.z, p.x, p.y + mid + half, p.z], o * 3);
        const a = fade * this.opacity;
        this.col.set([c.r * a, c.g * a, c.b * a, a, c.r * a, c.g * a, c.b * a, a], o * 4);
      }
    });
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
