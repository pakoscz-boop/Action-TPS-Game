import * as THREE from 'three';

// Visual-only secondary motion and particles for the character. Nothing here
// affects gameplay.

const GRAVITY = new THREE.Vector3(0, -9.8, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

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
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / (1 / 120))));
    for (const t of this.tails) {
      this.tailAnchor.copy(this.anchor).addScaledVector(this.right, t.offset);
      for (let s = 0; s < steps; s++) t.ribbon.step(dt / steps, this.tailAnchor, this.forward, this.right, time);
      t.ribbon.writeGeometry(this.right);
    }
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
