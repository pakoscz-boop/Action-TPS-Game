import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The player character: a slim anime-style fighter in a long, Japanese-
// inspired coat (cross collar, sash, wide sleeves) over a black turtleneck,
// with black gloves, lace-up boots and layered silver-blue hair. Everything
// is built from smooth custom surfaces (lathed shells, swept hair strands,
// flat collar bands) with physically based materials, attached to a joint
// hierarchy that the animator in character.js drives. The coat's skirt is
// simulated cloth (effects.js) hanging from J.coatAnchor.
//
// Conventions: feet at the origin, facing -Z, about 1.75 m tall. For every
// joint, a positive X rotation swings the limb below it forward (toward -Z);
// knees bend with negative X, elbows with positive X.

export const MODEL_PALETTE = {
  skin: '#f6d9c8',
  hair: '#a8b8cf',
  hairShade: '#7d8daa',
  eye: '#5f86b4',
  inner: '#1c1d24', // turtleneck and trousers
  coatBlue: '#3a77a2',
  coatLining: '#22465f',
  sash: '#857aa6',
  leather: '#16171c',
  laces: '#2b2d35',
  gloves: '#141519',
};

// Coat color for a team: the reference's muted teal-blue for Blue, the same
// fabric look in the team's hue otherwise.
export function coatColor(teamColor) {
  const hsl = {};
  teamColor.getHSL(hsl);
  const base = new THREE.Color(MODEL_PALETTE.coatBlue);
  const b = {};
  base.getHSL(b);
  return new THREE.Color().setHSL(hsl.h > 0.5 && hsl.h < 0.75 ? b.h : hsl.h, b.s, b.l);
}

// Anime face drawn on a canvas and wrapped onto the head: narrow, slightly
// half-lidded almond eyes with blue-grey irises, thin brows (mostly under
// the bangs), a hint of a nose and a small confident smile. The closed
// version uses smiling eye arcs.
function faceTexture(eyeColor, closed = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 256);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const side of [-1, 1]) {
    const x = 256 + side * 96;
    const y = 122;
    g.save();
    g.translate(x, y);
    g.scale(1.3, 1.3);
    g.translate(-x, -y);
    if (closed) {
      g.strokeStyle = '#2a2530';
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(x - 40, y + 4);
      g.quadraticCurveTo(x, y - 22, x + 40, y + 4);
      g.stroke();
    } else {
      // Eye white, almond shaped.
      g.fillStyle = '#fbfbff';
      g.beginPath();
      g.moveTo(x - 42, y + 2);
      g.quadraticCurveTo(x - side * 4, y - 34, x + 42, y - 4 + side * 2);
      g.quadraticCurveTo(x + side * 6, y + 30, x - 42, y + 2);
      g.fill();
      g.save();
      g.clip();
      // Iris with a darker top, a pupil and soft highlights.
      const iris = g.createLinearGradient(0, y - 34, 0, y + 30);
      iris.addColorStop(0, '#1d2a44');
      iris.addColorStop(0.55, eyeColor);
      iris.addColorStop(1, '#a9c6e6');
      g.fillStyle = iris;
      g.beginPath();
      g.ellipse(x + side * 3, y, 25, 31, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#121826';
      g.beginPath();
      g.ellipse(x + side * 3, y + 1, 10, 15, 0, 0, Math.PI * 2);
      g.fill();
      // Upper-lid shadow on the eye.
      g.fillStyle = 'rgba(40, 50, 80, 0.35)';
      g.fillRect(x - 50, y - 40, 100, 18);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath();
      g.ellipse(x + side * 3 - 9, y - 9, 6, 8, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.beginPath();
      g.arc(x + side * 3 + 10, y + 14, 4, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // Heavy upper lid line, tapering to a flick at the outer corner.
      g.strokeStyle = '#25212b';
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(x - side * 42, y + 2 - (side > 0 ? 0 : 0));
      g.quadraticCurveTo(x - side * 4, y - 36, x + side * 44, y - 6);
      g.stroke();
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x + side * 40, y - 6);
      g.lineTo(x + side * 52, y - 14);
      g.stroke();
      // Lower lash, thin and partial.
      g.strokeStyle = 'rgba(60, 50, 60, 0.65)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - side * 18, y + 24);
      g.quadraticCurveTo(x + side * 14, y + 28, x + side * 38, y + 6);
      g.stroke();
    }
    g.restore();
    // Brow: thin and a little raised, confident.
    g.strokeStyle = 'rgba(120, 132, 156, 0.9)';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x - side * 34, y - 52);
    g.quadraticCurveTo(x + side * 4, y - 66, x + side * 44, y - 56);
    g.stroke();
  }
  // Nose hint.
  g.strokeStyle = 'rgba(190, 130, 115, 0.55)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(262, 176);
  g.lineTo(256, 196);
  g.stroke();
  // Small smile, slightly open.
  g.fillStyle = '#7d3a3e';
  g.beginPath();
  g.moveTo(226, 226);
  g.quadraticCurveTo(256, 248, 288, 222);
  g.quadraticCurveTo(256, 236, 226, 226);
  g.fill();
  g.strokeStyle = '#6a2f33';
  g.lineWidth = 3.5;
  g.beginPath();
  g.moveTo(222, 224);
  g.quadraticCurveTo(256, 244, 292, 219);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createAnimeModel(teamColor) {
  const physical = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.8, ...o });
  const cloth = (color, o = {}) =>
    physical(color, {
      roughness: 0.82,
      sheen: 0.7,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45),
      ...o,
    });
  const coat = coatColor(teamColor);
  const mats = {
    skin: physical(MODEL_PALETTE.skin, {
      roughness: 0.5,
      specularIntensity: 0.3,
      sheen: 0.45,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#ff9a7a'),
      emissive: new THREE.Color('#4a1a0c'),
      emissiveIntensity: 0.14,
    }),
    hair: physical(MODEL_PALETTE.hair, { roughness: 0.36, sheen: 1, sheenRoughness: 0.3, sheenColor: new THREE.Color('#e6f0ff'), clearcoat: 0.15, clearcoatRoughness: 0.4 }),
    hairShade: physical(MODEL_PALETTE.hairShade, { roughness: 0.42, sheen: 0.8, sheenRoughness: 0.35, sheenColor: new THREE.Color('#d6e2f8') }),
    inner: cloth(MODEL_PALETTE.inner, { roughness: 0.75 }),
    coat: cloth(coat, { side: THREE.DoubleSide }),
    coatLining: cloth(MODEL_PALETTE.coatLining),
    sash: cloth(MODEL_PALETTE.sash, { roughness: 0.6 }),
    leather: physical(MODEL_PALETTE.leather, { roughness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.35 }),
    laces: physical(MODEL_PALETTE.laces, { roughness: 0.7 }),
    gloves: physical(MODEL_PALETTE.gloves, { roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.45 }),
    metal: physical('#9aa3b5', { roughness: 0.3, metalness: 0.8 }),
    glow: new THREE.MeshBasicMaterial({ color: '#7fe6ff' }),
  };

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, { shadow = true } = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const joint = (parent, x, y, z) => {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    parent.add(j);
    return j;
  };
  const lathe = (profile, segments = 48) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  // A seamless tapered limb segment hanging from its joint (top at y = 0,
  // bottom at -len): rounded ends, radius easing from rTop to rBottom with a
  // soft swell peaking at bulgeAt (0 top .. 1 bottom).
  const limb = (rTop, rBottom, len, bulge = 0, bulgeAt = 0.35) => {
    const pts = [];
    const cb = -len + rBottom;
    for (let i = 0; i <= 8; i++) {
      const t = -Math.PI / 2 + (i / 8) * (Math.PI / 2);
      pts.push([rBottom * Math.cos(t), cb + rBottom * Math.sin(t)]);
    }
    const ct = -rTop;
    for (let i = 1; i < 16; i++) {
      const u = i / 16;
      const fromTop = 1 - u;
      const ease = u * u * (3 - 2 * u);
      const r = rBottom + (rTop - rBottom) * ease + bulge * Math.exp(-(((fromTop - bulgeAt) / 0.28) ** 2)) * Math.sin(Math.PI * u);
      pts.push([r, cb + (ct - cb) * u]);
    }
    for (let i = 0; i <= 8; i++) {
      const t = (i / 8) * (Math.PI / 2);
      pts.push([Math.max(1e-4, rTop * Math.cos(t)), ct + rTop * Math.sin(t)]);
    }
    pts[0][0] = 1e-4;
    return lathe(pts);
  };
  // Smooth closed shell from a radius profile, scaled front-to-back.
  const shell = (profile, depth = 0.75, segments = 48) => lathe(profile, segments).scale(1, 1, depth);

  // A flat band of cloth (collar, lapel) swept along a curve, with rounded
  // edges from smooth normals. points: Vector3 path; outward: function giving
  // the band's outward direction at a point.
  const band = (points, width, thickness, outward) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const n = 40;
    const pos = [];
    const idx = [];
    const T = new THREE.Vector3();
    const N = new THREE.Vector3();
    const B = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = curve.getPointAt(t);
      curve.getTangentAt(t, T);
      N.copy(outward(p));
      N.addScaledVector(T, -N.dot(T)).normalize();
      B.crossVectors(T, N).normalize();
      const w = width * (0.85 + 0.15 * Math.sin(Math.PI * t));
      // Four corners of a rounded-rectangle cross-section (8 verts).
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const cx = Math.cos(a);
        const sy = Math.sin(a);
        const px = Math.sign(cx) * Math.abs(cx) ** 0.35 * w * 0.5;
        const py = Math.sign(sy) * Math.abs(sy) ** 0.35 * thickness * 0.5;
        pos.push(p.x + B.x * px + N.x * py, p.y + B.y * px + N.y * py, p.z + B.z * px + N.z * py);
      }
      if (i < n) {
        for (let k = 0; k < 8; k++) {
          const a = i * 8 + k;
          const b = i * 8 + ((k + 1) % 8);
          idx.push(a, a + 8, b, b, a + 8, b + 8);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };

  const root = new THREE.Group();
  const J = {};

  // ---------------------------------------------------------------- torso
  J.hips = joint(root, 0, 0.93, 0);
  add(J.hips, shell([[0, -0.11], [0.1, -0.1], [0.135, -0.04], [0.14, 0.03], [0.128, 0.09], [0, 0.1]], 0.78), mats.inner);
  // Sash around the waist (covers the join between coat top and skirt).
  add(J.hips, shell([[0.142, 0.03], [0.148, 0.05], [0.15, 0.09], [0.146, 0.13], [0.138, 0.15]], 0.8).translate(0, 0, 0), mats.sash);
  const knot = joint(J.hips, 0, 0.09, 0.118);
  add(knot, new THREE.SphereGeometry(0.03, 24, 16).scale(1.4, 0.9, 0.6), mats.sash);
  add(knot, band([new THREE.Vector3(0.01, 0, 0.01), new THREE.Vector3(0.025, -0.06, 0.03), new THREE.Vector3(0.02, -0.13, 0.04)], 0.045, 0.008, () => new THREE.Vector3(0, 0, 1)), mats.sash);
  add(knot, band([new THREE.Vector3(-0.01, 0, 0.01), new THREE.Vector3(-0.03, -0.05, 0.03), new THREE.Vector3(-0.035, -0.1, 0.04)], 0.04, 0.008, () => new THREE.Vector3(0, 0, 1)), mats.sash);
  // The coat skirt (simulated) hangs from this ring at the sash.
  J.coatAnchor = joint(J.hips, 0, 0.06, 0);

  J.spine = joint(J.hips, 0, 0.08, 0);
  // Coat over the waist and lower chest.
  add(J.spine, shell([[0, 0.0], [0.14, 0.0], [0.138, 0.06], [0.138, 0.12], [0.14, 0.2], [0, 0.205]], 0.68), mats.coat);
  J.chest = joint(J.spine, 0, 0.17, 0);
  // Chest and shoulders of the coat: a slim athletic V.
  add(J.chest, shell([[0, -0.11], [0.146, -0.105], [0.15, -0.05], [0.152, 0.0], [0.158, 0.08], [0.155, 0.15], [0.13, 0.205], [0.08, 0.235], [0, 0.24]], 0.7), mats.coat);
  // Black turtleneck showing at the V of the cross collar and up the neck.
  add(J.chest, shell([[0, 0.02], [0.09, 0.04], [0.1, 0.12], [0.085, 0.2], [0.06, 0.25], [0, 0.26]], 0.85).translate(0, 0, -0.03), mats.inner);
  // Cross collar (kimono style): right panel over left, meeting low on the chest.
  const collarOut = (p) => new THREE.Vector3(p.x * 1.2, 0.15, p.z - 0.04).normalize();
  // Under panel (character's right) runs from its shoulder to the
  // sternum; the over panel (left) runs from its shoulder past the sternum
  // down to the far side of the sash, giving the kimono "y" opening.
  const underLapel = [
    new THREE.Vector3(0.07, 0.235, 0.03), new THREE.Vector3(0.082, 0.2, -0.07), new THREE.Vector3(0.05, 0.12, -0.112), new THREE.Vector3(0.005, 0.04, -0.12),
  ];
  const overLapel = [
    new THREE.Vector3(-0.07, 0.235, 0.03), new THREE.Vector3(-0.082, 0.2, -0.07), new THREE.Vector3(-0.05, 0.12, -0.116),
    new THREE.Vector3(0.0, 0.04, -0.124), new THREE.Vector3(0.05, -0.04, -0.122), new THREE.Vector3(0.085, -0.08, -0.112),
  ];
  add(J.chest, band(underLapel, 0.045, 0.014, collarOut), mats.coatLining);
  add(J.chest, band(overLapel, 0.05, 0.016, collarOut), mats.coatLining);
  // Collar back, around the neck.
  add(J.chest, band([new THREE.Vector3(-0.07, 0.235, 0.03), new THREE.Vector3(-0.045, 0.25, 0.08), new THREE.Vector3(0.045, 0.25, 0.08), new THREE.Vector3(0.07, 0.235, 0.03)], 0.05, 0.016, (p) => new THREE.Vector3(p.x, 0.3, p.z).normalize()), mats.coat);

  // Weapon slung across the back, outside the coat.
  const holster = joint(J.chest, 0.0, 0.06, 0.135);
  holster.rotation.z = 0.8;
  add(holster, limb(0.026, 0.022, 0.62).translate(0, 0.31, 0).scale(1, 1, 1.15), mats.leather);
  add(holster, limb(0.012, 0.012, 0.42).translate(0, 0.21, 0.022), mats.metal);
  add(holster, new THREE.CylinderGeometry(0.004, 0.004, 0.36, 8), mats.glow, 0.02, 0, 0.012);

  // ----------------------------------------------------------------- head
  J.neck = joint(J.chest, 0, 0.22, 0);
  add(J.neck, limb(0.043, 0.047, 0.14), mats.skin, 0, 0.1, 0);
  // Turtleneck collar around the neck.
  add(J.neck, shell([[0.05, -0.02], [0.056, 0.0], [0.054, 0.04], [0.049, 0.07], [0.046, 0.075]], 1, 40), mats.inner);
  J.head = joint(J.neck, 0, 0.09, 0);
  const headR = 0.128;
  // One continuous head: a sphere sculpted into a slim jaw and pointed chin.
  const headGeo = new THREE.SphereGeometry(headR, 64, 48);
  const hp = headGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i);
    const y = hp.getY(i);
    const z = hp.getZ(i);
    const lower = THREE.MathUtils.clamp((-y / headR - 0.25) / 0.75, 0, 1);
    const front = THREE.MathUtils.clamp(-z / headR, 0, 1);
    const l2 = lower * lower;
    hp.setXYZ(i, x * (1 - 0.38 * l2), y - headR * 0.24 * l2 * (0.4 + 0.6 * front), z * (1 - (z > 0 ? 0.32 : 0.1) * lower) - headR * 0.07 * l2 * front);
  }
  headGeo.computeVertexNormals();
  const skull = add(J.head, headGeo, mats.skin, 0, 0.11, 0);
  skull.scale.set(0.92, 1, 0.97);
  // Ears, mostly hidden under the hair.
  for (const s of [-1, 1]) add(J.head, new THREE.SphereGeometry(0.022, 20, 14).scale(0.45, 1, 0.8), mats.skin, s * 0.112, 0.1, 0.005);

  // Face decal wrapped onto the head; lit like the skin so it never glows.
  const faceGeo = new THREE.PlaneGeometry(0.25, 0.125, 24, 12);
  const fp = faceGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const v = new THREE.Vector3(fp.getX(i), fp.getY(i) - 0.026, -headR).normalize().multiplyScalar(headR + 0.0015);
    fp.setXYZ(i, v.x * 0.92, v.y, v.z * 0.97);
  }
  faceGeo.computeVertexNormals();
  const faceTextures = { open: faceTexture(MODEL_PALETTE.eye), closed: faceTexture(MODEL_PALETTE.eye, true) };
  const face = new THREE.Mesh(
    faceGeo,
    new THREE.MeshStandardMaterial({ map: faceTextures.open, transparent: true, alphaTest: 0.04, roughness: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  face.position.y = 0.11;
  face.raycast = () => {};
  J.head.add(face);
  J.face = face;
  J.faceTextures = faceTextures;

  // ----------------------------------------------------------------- hair
  // Layered silver-blue hair: a smooth base volume plus swept, tapered
  // strands in layers (crown, mid, bangs, side locks, nape) and an ahoge.
  // Strand groups pivot near the crown so the animator can sway them.
  const hairRoot = joint(J.head, 0, 0.11, 0); // skull center
  J.hair = hairRoot;
  const R = headR * 1.02;
  const sph = (phi, el, r) => new THREE.Vector3(r * Math.cos(el) * Math.sin(phi), r * Math.sin(el), -r * Math.cos(el) * Math.cos(phi));
  // Tapered strand swept along a path; flattened against the head.
  const strandGeo = (points, width, thick) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const n = 18;
    const ring = 10;
    const pos = [];
    const idx = [];
    const T = new THREE.Vector3();
    const N = new THREE.Vector3();
    const Bn = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = curve.getPointAt(t);
      curve.getTangentAt(t, T);
      N.copy(p).normalize();
      N.addScaledVector(T, -N.dot(T));
      if (N.lengthSq() < 1e-6) N.set(0, 0, 1);
      N.normalize();
      Bn.crossVectors(T, N).normalize();
      const f = i === n ? 0 : (1 - t) ** 0.75 * (0.75 + 0.6 * Math.sin(Math.min(1, t * 3) * Math.PI * 0.5));
      for (let k = 0; k < ring; k++) {
        const a = (k / ring) * Math.PI * 2;
        const bx = Math.cos(a) * width * 0.5 * f;
        const ny = Math.sin(a) * thick * 0.5 * f * (Math.sin(a) > 0 ? 1 : 0.6); // flatter underside
        pos.push(p.x + Bn.x * bx + N.x * ny, p.y + Bn.y * bx + N.y * ny, p.z + Bn.z * bx + N.z * ny);
      }
      if (i < n) {
        for (let k = 0; k < ring; k++) {
          const a = i * ring + k;
          const b = i * ring + ((k + 1) % ring);
          idx.push(a, a + ring, b, b, a + ring, b + ring);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  // A strand growing from (phi, el) on the scalp, hugging the head's
  // curve then falling. stopEl: where it leaves the head and drops
  // straight; lift: how far it stands off the scalp (volume); curl: sideways
  // flick at the tip (radians of phi).
  const strand = (group, pivot, { phi, el, length, width = 0.05, thick = 0.022, stopEl = -0.2, lift = 0.012, curl = 0, out = 0, mat = mats.hair }) => {
    const pts = [];
    let e = el;
    let ph = phi;
    let r = R + lift;
    let p = sph(ph, e, r);
    pts.push(sph(phi, el + 0.12, R * 0.92));
    pts.push(p.clone());
    let travelled = 0;
    const step = length / 6;
    while (travelled < length - 1e-6) {
      const k = travelled / length;
      if (e > stopEl) {
        e -= step / r;
        ph += (curl * step) / length;
        r += out * step;
        p = sph(ph, Math.max(e, stopEl), r);
      } else {
        p = p.clone().add(new THREE.Vector3(Math.sin(ph) * out * step * 2 + curl * 0.02 * k, -step, -Math.cos(ph) * out * step * 2));
      }
      pts.push(p.clone());
      travelled += step;
    }
    const geo = strandGeo(pts.map((v) => v.sub(pivot)), width, thick);
    return add(group, geo, mat, 0, 0, 0, { shadow: true });
  };
  const hairGroup = (pivot) => {
    const g = joint(hairRoot, pivot.x, pivot.y, pivot.z);
    return g;
  };
  // Base volume: a smooth cap over the top, sides and back of the head.
  // Base volume: a smooth cap clamped to a hairline that sits high on the
  // forehead, drops past the ears and low at the nape.
  {
    const cap = new THREE.SphereGeometry(R * 1.045, 64, 40);
    const cp = cap.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < cp.count; i++) {
      v.fromBufferAttribute(cp, i);
      const r = v.length();
      const el = Math.asin(THREE.MathUtils.clamp(v.y / r, -1, 1));
      const phi = Math.atan2(v.x, -v.z);
      const minEl = -0.62 + 1.12 * ((1 + Math.cos(phi)) / 2) ** 1.6;
      if (el < minEl) {
        // Fold everything below the hairline up onto it, tucked slightly in.
        const p = sph(phi, minEl, r * 0.985);
        cp.setXYZ(i, p.x, p.y, p.z);
      }
    }
    cap.computeVertexNormals();
    add(hairRoot, cap, mats.hair, 0, 0.008, 0.006);
  }
  const crownPivot = new THREE.Vector3(0, R * 0.8, 0.01);
  const crown = hairGroup(crownPivot);
  const bangs = hairGroup(new THREE.Vector3(0, R * 0.75, -R * 0.4));
  const sideL = hairGroup(new THREE.Vector3(-R * 0.6, R * 0.55, 0));
  const sideR = hairGroup(new THREE.Vector3(R * 0.6, R * 0.55, 0));
  const back = hairGroup(new THREE.Vector3(0, R * 0.55, R * 0.5));
  const ahogeG = hairGroup(new THREE.Vector3(0, R * 1.02, -0.01));
  const pv = (g) => g.position.clone();
  // Crown layer: short strands flicking outward all round for volume.
  for (let i = 0; i < 16; i++) {
    const phi = (i / 16) * Math.PI * 2 + 0.2;
    const front = Math.cos(phi) > 0.55;
    if (front) continue;
    strand(crown, pv(crown), { phi, el: 1.05, length: 0.11, width: 0.06, thick: 0.024, stopEl: 0.25, lift: 0.016, out: 0.12, curl: (i % 2 ? 0.25 : -0.25), mat: i % 3 === 0 ? mats.hairShade : mats.hair });
  }
  // Back and nape: longer layered strands to the nape, alternating shades.
  for (let i = 0; i < 9; i++) {
    const phi = Math.PI + (i / 8 - 0.5) * 2.4;
    strand(back, pv(back), { phi, el: 0.75, length: 0.2 + 0.03 * Math.cos((i / 8 - 0.5) * Math.PI), width: 0.058, thick: 0.024, stopEl: -0.45, lift: 0.018, out: 0.05, curl: (i - 4) * 0.04, mat: i % 2 ? mats.hairShade : mats.hair });
  }
  // Side locks framing the face, down to the jaw.
  for (const [g, s] of [[sideL, -1], [sideR, 1]]) {
    for (let k = 0; k < 3; k++) {
      strand(g, pv(g), { phi: s * (1.05 + k * 0.28), el: 0.7 - k * 0.08, length: 0.2 - k * 0.02, width: 0.05, thick: 0.02, stopEl: -0.1, lift: 0.014, out: 0.03, curl: s * -0.08, mat: k === 1 ? mats.hairShade : mats.hair });
    }
  }
  // Bangs: layered and swept, one long lock falling over the right eye.
  // [phi, length, curl]: ending around the brows, one longer lock dipping
  // over the right eye.
  const bangSpec = [
    [-0.66, 0.12, -0.08], [-0.42, 0.13, 0.06], [-0.2, 0.14, 0.12], [0.02, 0.15, 0.1], [0.22, 0.2, 0.04], [0.44, 0.15, -0.08], [0.66, 0.12, -0.12],
  ];
  bangSpec.forEach(([phi, len, curl], i) => {
    strand(bangs, pv(bangs), { phi, el: 0.98, length: len, width: 0.06, thick: 0.02, stopEl: 0.3, lift: 0.018, out: 0.08, curl, mat: i % 3 === 1 ? mats.hairShade : mats.hair });
  });
  // Ahoge: one antenna strand arcing up and back from the crown.
  {
    const a = ahogeG.position;
    const pts = [
      new THREE.Vector3(0, R * 0.96, 0.0), new THREE.Vector3(0.005, R * 1.25, -0.02), new THREE.Vector3(0.01, R * 1.55, 0.02),
      new THREE.Vector3(0.012, R * 1.62, 0.08), new THREE.Vector3(0.01, R * 1.45, 0.12),
    ].map((v) => v.sub(a));
    add(ahogeG, strandGeo(pts, 0.03, 0.014), mats.hair);
  }
  J.hairGroups = { crown, bangs, sideL, sideR, back, ahoge: ahogeG };

  // ---------------------------------------------------------------- hands
  // Gloved hands: palm, four fingers with three joints each and an
  // opposable thumb, driven by the hand physics in hands.js. With the arm
  // hanging, the palm faces the body (medial = -side on X), fingers point
  // down (-Y), the index finger is at the front (-Z). A finger curls toward
  // the palm by rotating its joints around Z (rotation.z = -side * angle) and
  // spreads by rotating around X.
  const fingerGeo = new Map();
  const segment = (r, len) => {
    const key = `${r}:${len}`;
    if (!fingerGeo.has(key)) fingerGeo.set(key, new THREE.CapsuleGeometry(r, Math.max(0.001, len - r), 6, 14).translate(0, -len / 2 + r * 0.5, 0));
    return fingerGeo.get(key);
  };
  const FINGERS = [
    { z: -0.025, y: -0.072, len: [0.033, 0.022, 0.018], r: 0.01 }, // index
    { z: -0.008, y: -0.077, len: [0.036, 0.024, 0.019], r: 0.0103 }, // middle
    { z: 0.008, y: -0.074, len: [0.033, 0.022, 0.018], r: 0.0098 }, // ring
    { z: 0.024, y: -0.066, len: [0.026, 0.017, 0.015], r: 0.0088 }, // pinky
  ];
  const buildHand = (wrist, side) => {
    const medial = -side;
    add(wrist, new THREE.SphereGeometry(1, 32, 22).scale(0.018, 0.044, 0.037), mats.gloves, medial * 0.002, -0.037, 0);
    // Glove cuff over the wrist.
    add(wrist, shell([[0.03, 0.02], [0.032, -0.0], [0.031, -0.025], [0.026, -0.03]], 0.85, 32), mats.gloves);
    const fingers = FINGERS.map((f) => {
      const joints = [];
      let parent = joint(wrist, medial * 0.002, f.y, f.z);
      for (let k = 0; k < 3; k++) {
        const j = k === 0 ? parent : joint(parent, 0, -f.len[k - 1], 0);
        add(j, segment(f.r * (1 - k * 0.1), f.len[k]), mats.gloves, 0, 0, 0, { shadow: false });
        joints.push(j);
        parent = j;
      }
      return joints;
    });
    const thumbBase = joint(wrist, medial * 0.012, -0.022, -0.029);
    thumbBase.rotation.set(0.75, 0, -side * 0.35);
    const thumbLen = [0.029, 0.021, 0.018];
    const thumb = [];
    let parent = thumbBase;
    for (let k = 0; k < 3; k++) {
      const j = joint(parent, 0, k === 0 ? 0 : -thumbLen[k - 1], 0);
      add(j, segment(0.012 * (1 - k * 0.1), thumbLen[k]), mats.gloves, 0, 0, 0, { shadow: false });
      thumb.push(j);
      parent = j;
    }
    return { fingers, thumb };
  };

  // ----------------------------------------------------------------- arms
  // Coat sleeves: fitted at the shoulder, opening into wide kimono sleeves
  // that end mid-forearm, with the black turtleneck sleeve and glove below.
  const arm = (side) => {
    const shoulder = joint(J.chest, side * 0.18, 0.17, 0);
    add(shoulder, new THREE.SphereGeometry(0.052, 32, 22).scale(0.9, 0.85, 0.9), mats.coat, -side * 0.008, -0.01, 0);
    add(shoulder, limb(0.052, 0.056, 0.29, 0.003, 0.45), mats.coat, 0, 0.01, 0);
    const elbow = joint(shoulder, 0, -0.27, 0);
    add(elbow, limb(0.038, 0.029, 0.27, 0.006, 0.25), mats.inner, 0, 0.03, 0);
    // Wide sleeve: an open, flared drape from the elbow, lined inside.
    // It hangs from its own pivot so the animator can let it swing toward
    // gravity instead of pointing wherever the forearm points.
    const sleeveDrape = joint(elbow, 0, 0.03, 0);
    const sleeve = [[0.062, 0.01], [0.068, -0.03], [0.079, -0.09], [0.09, -0.15], [0.097, -0.19], [0.098, -0.205]];
    add(sleeveDrape, lathe(sleeve, 48).scale(1, 1, 1.05), mats.coat, 0, 0, 0.004);
    add(sleeveDrape, lathe(sleeve.map(([r, y]) => [r - 0.006, y]), 48), mats.coatLining, 0, 0, 0.004);
    const wrist = joint(elbow, 0, -0.24, 0);
    const hand = buildHand(wrist, side);
    return { shoulder, elbow, wrist, hand, sleeve: sleeveDrape };
  };
  J.armL = arm(-1);
  J.armR = arm(1);

  // ----------------------------------------------------------------- legs
  // Slim dark trousers into black lace-up boots with a low heel.
  const leg = (side) => {
    const hip = joint(J.hips, side * 0.082, -0.03, 0);
    add(hip, limb(0.074, 0.054, 0.5, 0.008, 0.3), mats.inner, 0, 0.04, 0);
    const knee = joint(hip, 0, -0.43, 0);
    add(knee, limb(0.056, 0.046, 0.3, 0.008, 0.3), mats.inner, 0, 0.04, 0);
    // Boot shaft from mid-shin to the ankle.
    add(knee, shell([[0, -0.43], [0.052, -0.425], [0.055, -0.38], [0.05, -0.3], [0.056, -0.2], [0.06, -0.16], [0.058, -0.155]], 0.95, 40), mats.leather);
    // Laces: small criss-crosses up the front of the shaft.
    for (let k = 0; k < 5; k++) {
      const yy = -0.37 + k * 0.042;
      for (const d of [-1, 1]) {
        add(knee, band([new THREE.Vector3(-0.018 * d, yy, -0.052), new THREE.Vector3(0, yy + 0.012, -0.057), new THREE.Vector3(0.018 * d, yy + 0.024, -0.052)], 0.006, 0.004, (p) => new THREE.Vector3(p.x, 0, p.z).normalize()), mats.laces, 0, 0, 0, { shadow: false });
      }
    }
    const ankle = joint(knee, 0, -0.42, 0);
    // Foot: one smooth lathed shoe body, toe slightly pointed.
    const foot = lathe([[0, -0.11], [0.035, -0.105], [0.05, -0.06], [0.052, 0.0], [0.05, 0.06], [0.044, 0.1], [0, 0.11]], 40)
      .rotateX(Math.PI / 2)
      .scale(1, 0.8, 1);
    add(ankle, foot, mats.leather, 0, -0.035, -0.045);
    add(ankle, new THREE.SphereGeometry(1, 32, 16).scale(0.05, 0.012, 0.12), mats.inner, 0, -0.072, -0.045); // sole
    add(ankle, new THREE.SphereGeometry(1, 24, 12).scale(0.036, 0.022, 0.03), mats.inner, 0, -0.068, 0.04); // heel
    return { hip, knee, ankle };
  };
  J.legL = leg(-1);
  J.legR = leg(1);

  mergeStaticParts(root, J);
  return { root, joints: J, mats };
}

// Performance: the model is built from ~130 small meshes, each a draw call
// (twice with shadows). Meshes that hang off the same joint, share a
// material and are never touched again move together anyway, so they are
// merged into one mesh per (joint, material, shadow flag). Anything the rig
// references (joints, the face whose texture blinks, groups) is left alone.
function mergeStaticParts(root, J) {
  const keep = new Set();
  const visit = (v) => {
    if (!v || typeof v !== 'object' || keep.has(v)) return;
    if (v.isObject3D) { keep.add(v); return; }
    if (v.isTexture || v.isMaterial) return;
    for (const k of Object.keys(v)) visit(v[k]);
  };
  visit(J);
  const parents = [];
  root.traverse((o) => parents.push(o));
  for (const parent of parents) {
    const buckets = new Map();
    for (const m of parent.children) {
      if (!m.isMesh || keep.has(m) || m.children.length || Array.isArray(m.material)) continue;
      const g = m.geometry;
      const attrs = Object.keys(g.attributes).sort().join(',');
      if (attrs !== 'normal,position,uv' && attrs !== 'normal,position') continue;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) continue;
      const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${attrs}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(m);
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        m.updateMatrix();
        const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
        g.clearGroups();
        return g;
      });
      const merged = new THREE.Mesh(mergeGeometries(geos), list[0].material);
      merged.castShadow = list[0].castShadow;
      merged.receiveShadow = list[0].receiveShadow;
      for (const m of list) parent.remove(m);
      parent.add(merged);
    }
  }
}
