import * as THREE from 'three';

// Cel-shaded anime-style humanoid built from primitives, with a joint
// hierarchy the animator in character.js drives.
//
// Conventions: feet at the origin, facing -Z, 1.75 m tall. For every joint,
// a positive X rotation swings the limb below it forward (toward -Z); knees
// bend with negative X, elbows with positive X.

export const MODEL_PALETTE = {
  skin: '#ffd8c4',
  hair: '#e8ecf7',
  hairShade: '#aeb8d6',
  eye: '#1d6dff',
  suit: '#262a36',
  jacketTrim: '#f5f7fb',
  boots: '#f1f3f7',
  soles: '#1b1e27',
  gloves: '#1f222c',
  outline: '#121521',
  scarf: '#f3f4f8',
};

// Three-step light ramp for the toon look.
function toonRamp() {
  const data = new Uint8Array([140, 140, 140, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// Inverted-hull outline: the back faces pushed out along their normals.
function outlineMaterial(thickness) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(MODEL_PALETTE.outline) }, thickness: { value: thickness } },
    vertexShader: /* glsl */ `
      uniform float thickness;
      void main() {
        vec3 p = position + normalize(normal) * thickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      void main() { gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.BackSide,
  });
}

// Anime face: big eyes with highlights, small brows and mouth, drawn on a
// canvas and wrapped onto the front of the head.
function faceTexture(eyeColor, closed = false) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 128);
  for (const side of [-1, 1]) {
    const x = 128 + side * 52;
    if (closed) {
      // Closed eye: a soft downward curve with a lash flick.
      g.strokeStyle = '#121521';
      g.lineWidth = 6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x - 22, 70);
      g.quadraticCurveTo(x, 82, x + 22, 70);
      g.stroke();
      g.beginPath();
      g.moveTo(x + side * 22, 70);
      g.lineTo(x + side * 30, 64);
      g.stroke();
    } else {
      // Eye white and iris.
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(x, 66, 22, 28, 0, 0, Math.PI * 2);
      g.fill();
      const iris = g.createLinearGradient(0, 40, 0, 94);
      iris.addColorStop(0, '#0a1440');
      iris.addColorStop(1, eyeColor);
      g.fillStyle = iris;
      g.beginPath();
      g.ellipse(x + side * 2, 70, 17, 24, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#060912';
      g.beginPath();
      g.ellipse(x + side * 2, 72, 8, 12, 0, 0, Math.PI * 2);
      g.fill();
      // Highlights.
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(x + side * 2 - 7, 58, 6, 8, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(x + side * 2 + 7, 84, 3, 0, Math.PI * 2);
      g.fill();
      // Upper lash line.
      g.strokeStyle = '#121521';
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.ellipse(x, 66, 24, 30, 0, Math.PI * 1.08, Math.PI * 1.92);
      g.stroke();
      g.beginPath();
      g.moveTo(x + side * 22, 50);
      g.lineTo(x + side * 32, 44);
      g.stroke();
    }
    // Blush.
    g.fillStyle = 'rgba(255, 120, 130, 0.35)';
    g.beginPath();
    g.ellipse(x + side * 6, 104, 16, 6, 0, 0, Math.PI * 2);
    g.fill();
    // Brow.
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x - side * 18, 22);
    g.quadraticCurveTo(x, 14, x + side * 24, 22);
    g.stroke();
  }
  // Mouth.
  g.strokeStyle = '#8a3b3b';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(120, 118);
  g.quadraticCurveTo(128, 122, 136, 117);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAnimeModel(teamColor) {
  const ramp = toonRamp();
  const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...extra });
  const mats = {
    skin: toon(MODEL_PALETTE.skin),
    hair: toon(MODEL_PALETTE.hair),
    hairShade: toon(MODEL_PALETTE.hairShade),
    suit: toon(MODEL_PALETTE.suit),
    jacket: toon(teamColor),
    trim: toon(MODEL_PALETTE.jacketTrim),
    boots: toon(MODEL_PALETTE.boots),
    soles: toon(MODEL_PALETTE.soles),
    gloves: toon(MODEL_PALETTE.gloves),
    glow: new THREE.MeshBasicMaterial({ color: '#22e3ff' }),
    scarf: toon(MODEL_PALETTE.scarf),
  };
  const outlineThin = outlineMaterial(0.008);
  const outlineThick = outlineMaterial(0.012);
  const outlineFine = outlineMaterial(0.0035); // fingers

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, { outline = 'thin', shadow = true } = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (outline) {
      const o = new THREE.Mesh(geo, outline === 'thick' ? outlineThick : outline === 'fine' ? outlineFine : outlineThin);
      o.raycast = () => {};
      m.add(o);
    }
    parent.add(m);
    return m;
  };
  const joint = (parent, x, y, z) => {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    parent.add(j);
    return j;
  };
  const capsule = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 8, 20);
  // Smooth body shell from a radius profile [[radius, y], ...] closed at both ends.
  const lathe = (profile) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28);

  const root = new THREE.Group();
  const J = {};

  // Hips and pelvis.
  J.hips = joint(root, 0, 0.93, 0);
  add(J.hips, new THREE.SphereGeometry(0.14, 18, 12).scale(1.05, 0.75, 0.8), mats.suit, 0, 0, 0);
  // Belt.
  add(J.hips, new THREE.TorusGeometry(0.135, 0.022, 10, 32).rotateX(Math.PI / 2).scale(1, 1, 0.8), mats.trim, 0, 0.06, 0);

  // Spine and chest.
  J.spine = joint(J.hips, 0, 0.08, 0);
  add(J.spine, lathe([[0, -0.03], [0.11, -0.02], [0.122, 0.04], [0.112, 0.12], [0.125, 0.19], [0, 0.2]]).scale(1, 1, 0.78), mats.suit, 0, 0, 0);
  J.chest = joint(J.spine, 0, 0.17, 0);
  // Cropped jacket over the chest.
  add(J.chest, lathe([[0, -0.085], [0.118, -0.08], [0.13, -0.02], [0.152, 0.08], [0.165, 0.16], [0.14, 0.21], [0.07, 0.235], [0, 0.24]]).scale(1, 1, 0.72), mats.jacket, 0, 0, 0, { outline: 'thick' });
  add(J.chest, new THREE.TorusGeometry(0.12, 0.012, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 0.72), mats.trim, 0, -0.075, 0, { outline: false }); // hem trim
  add(J.chest, new THREE.TorusGeometry(0.085, 0.025, 8, 20).rotateX(Math.PI / 2), mats.trim, 0, 0.21, 0); // collar
  // Back unit with a holstered weapon.
  add(J.chest, capsule(0.07, 0.22).scale(1.35, 1, 0.55), mats.suit, 0, 0.06, 0.13);
  for (const x of [-0.055, 0.055]) add(J.chest, new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8), mats.glow, x, 0.06, 0.17, { outline: false });
  const holster = joint(J.chest, 0.02, 0.02, 0.19);
  holster.rotation.z = 0.75;
  add(holster, capsule(0.035, 0.62).scale(1, 1, 1.2), mats.suit, 0, 0, 0);
  add(holster, capsule(0.009, 0.48), mats.glow, 0.03, 0, 0, { outline: false });

  // Scarf wrapped around the neck; its tails are simulated in character.js
  // and hang from this anchor at the back of the neck.
  add(J.chest, new THREE.TorusGeometry(0.075, 0.034, 10, 28).rotateX(Math.PI / 2 - 0.15), mats.scarf, 0, 0.25, 0.005, { outline: 'thin' });
  J.scarfAnchor = joint(J.chest, 0.02, 0.24, 0.07);

  // Neck and head (anime proportions: large head, small jaw).
  J.neck = joint(J.chest, 0, 0.22, 0);
  add(J.neck, new THREE.CylinderGeometry(0.042, 0.05, 0.1, 10), mats.skin, 0, 0.04, 0);
  J.head = joint(J.neck, 0, 0.09, 0);
  const headR = 0.135;
  const skull = add(J.head, new THREE.SphereGeometry(headR, 28, 20), mats.skin, 0, 0.11, 0, { outline: 'thick' });
  skull.scale.set(0.95, 1, 0.98);
  // Tapered chin.
  add(J.head, new THREE.SphereGeometry(0.085, 16, 12).scale(1, 0.85, 0.9), mats.skin, 0, 0.035, -0.035, { outline: false });

  // Face decal wrapped onto the sphere.
  const faceGeo = new THREE.PlaneGeometry(0.25, 0.125, 16, 8);
  const pos = faceGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3(pos.getX(i), pos.getY(i) - 0.02, -headR).normalize().multiplyScalar(headR + 0.002);
    pos.setXYZ(i, v.x * 0.95, v.y, v.z * 0.98);
  }
  faceGeo.computeVertexNormals();
  const faceTextures = { open: faceTexture(MODEL_PALETTE.eye), closed: faceTexture(MODEL_PALETTE.eye, true) };
  const face = new THREE.Mesh(
    faceGeo,
    new THREE.MeshBasicMaterial({ map: faceTextures.open, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide }),
  );
  face.position.y = 0.11; // skull center
  face.raycast = () => {};
  J.head.add(face);
  J.face = face;
  J.faceTextures = faceTextures;

  // Spiky hair: a cap, a longer back piece, and spikes.
  const hairRoot = joint(J.head, 0, 0.11, 0);
  J.hair = hairRoot;
  add(hairRoot, new THREE.SphereGeometry(headR * 1.09, 24, 14, 0, Math.PI * 2, 0, 1.25), mats.hair, 0, 0.01, 0.005, { outline: 'thick' });
  add(hairRoot, new THREE.SphereGeometry(headR * 1.07, 20, 14, 0, Math.PI, 0, 2.3), mats.hair, 0, 0.0, 0.012, { outline: 'thick' });
  const spike = (len, r, x, y, z, rx, rz, mat = mats.hair) => {
    const s = add(hairRoot, new THREE.ConeGeometry(r, len, 6), mat, x, y, z);
    s.rotation.set(rx, 0, rz);
    s.translateY(len * 0.35);
    return s;
  };
  // Crown spikes swept back.
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 2.2;
    spike(0.17, 0.045, Math.sin(a) * 0.08, 0.1, 0.05 + Math.cos(a) * 0.03, 1.15 + Math.cos(a) * 0.25, -Math.sin(a) * 0.9);
  }
  // Back spikes pointing down and out.
  for (let i = 0; i < 6; i++) {
    const a = (i / 5 - 0.5) * 2.4;
    spike(0.16, 0.042, Math.sin(a) * 0.1, -0.02, 0.1, 2.3, -Math.sin(a) * 0.7, i % 2 ? mats.hairShade : mats.hair);
  }
  // Side locks framing the face.
  for (const side of [-1, 1]) spike(0.15, 0.03, side * 0.132, -0.03, -0.015, Math.PI, side * 0.12);
  // Bangs over the forehead.
  for (const [x, rz, len] of [[-0.08, 0.3, 0.09], [-0.03, 0.08, 0.1], [0.025, -0.12, 0.095], [0.075, -0.35, 0.085]]) {
    spike(len, 0.034, x, 0.1, -0.1, Math.PI + 0.35, rz);
  }

  // Hands: a gloved palm, four fingers with three joints each and an
  // opposable thumb, all driven by the hand physics in hands.js.
  // With the arm hanging, the palm faces the body (medial = -side on X),
  // fingers point down (-Y), the index finger is at the front (-Z).
  // A finger curls toward the palm by rotating its joints around Z
  // (rotation.z = -side * angle) and spreads by rotating around X.
  const fingerGeo = new Map();
  const segment = (r, len) => {
    const key = `${r}:${len}`;
    if (!fingerGeo.has(key)) fingerGeo.set(key, new THREE.CapsuleGeometry(r, Math.max(0.001, len - r), 4, 10).translate(0, -len / 2 + r * 0.5, 0));
    return fingerGeo.get(key);
  };
  const FINGERS = [
    // z offset, base y, segment lengths, radius
    { z: -0.026, y: -0.074, len: [0.034, 0.023, 0.019], r: 0.0105 }, // index
    { z: -0.0085, y: -0.079, len: [0.037, 0.025, 0.02], r: 0.0108 }, // middle
    { z: 0.0085, y: -0.076, len: [0.034, 0.023, 0.019], r: 0.0102 }, // ring
    { z: 0.025, y: -0.068, len: [0.027, 0.018, 0.016], r: 0.0092 }, // pinky
  ];
  const buildHand = (wrist, side) => {
    const medial = -side;
    // Palm and back of the hand, gloved.
    add(wrist, new THREE.SphereGeometry(1, 18, 12).scale(0.019, 0.046, 0.039), mats.gloves, medial * 0.002, -0.038, 0);
    add(wrist, new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6).rotateX(Math.PI / 2), mats.glow, -medial * 0.017, -0.04, 0, { outline: false }); // glove light strip
    const fingers = FINGERS.map((f) => {
      const joints = [];
      let parent = joint(wrist, medial * 0.002, f.y, f.z);
      for (let k = 0; k < 3; k++) {
        const j = k === 0 ? parent : joint(parent, 0, -f.len[k - 1], 0);
        const r = f.r * (1 - k * 0.1);
        // Fingerless gloves: the first segment is covered, the rest is skin.
        add(j, segment(r, f.len[k]), k === 0 ? mats.gloves : mats.skin, 0, 0, 0, { outline: 'fine', shadow: false });
        joints.push(j);
        parent = j;
      }
      return joints;
    });
    // Thumb: rooted at the front of the palm, angled forward and toward the palm.
    const thumbBase = joint(wrist, medial * 0.012, -0.022, -0.03);
    thumbBase.rotation.set(0.75, 0, -side * 0.35);
    const thumbLen = [0.03, 0.022, 0.019];
    const thumb = [];
    let parent = thumbBase;
    for (let k = 0; k < 3; k++) {
      const j = joint(parent, 0, k === 0 ? 0 : -thumbLen[k - 1], 0);
      add(j, segment(0.0125 * (1 - k * 0.1), thumbLen[k]), k === 0 ? mats.gloves : mats.skin, 0, 0, 0, { outline: 'fine', shadow: false });
      thumb.push(j);
      parent = j;
    }
    return { fingers, thumb };
  };

  // Arms.
  const arm = (side) => {
    const shoulder = joint(J.chest, side * 0.19, 0.17, 0);
    add(shoulder, new THREE.SphereGeometry(0.065, 14, 10), mats.jacket, 0, 0, 0); // shoulder cap
    add(shoulder, capsule(0.048, 0.28), mats.jacket, 0, -0.13, 0);
    add(shoulder, new THREE.TorusGeometry(0.048, 0.012, 8, 24).rotateX(Math.PI / 2), mats.trim, 0, -0.22, 0); // cuff
    const elbow = joint(shoulder, 0, -0.27, 0);
    add(elbow, capsule(0.04, 0.25), mats.skin, 0, -0.11, 0);
    const wrist = joint(elbow, 0, -0.24, 0);
    add(elbow, new THREE.SphereGeometry(0.043, 16, 12), mats.skin, 0, 0, 0, { outline: false }); // smooth elbow
    const hand = buildHand(wrist, side);
    return { shoulder, elbow, wrist, hand };
  };
  J.armL = arm(-1);
  J.armR = arm(1);

  // Legs.
  const leg = (side) => {
    const hip = joint(J.hips, side * 0.085, -0.03, 0);
    add(hip, capsule(0.072, 0.44), mats.suit, 0, -0.2, 0);
    const knee = joint(hip, 0, -0.43, 0);
    add(knee, capsule(0.058, 0.3), mats.suit, 0, -0.12, 0);
    // Tall boots.
    add(knee, new THREE.SphereGeometry(0.062, 16, 12), mats.suit, 0, 0, 0, { outline: false }); // smooth knee
    add(knee, lathe([[0, -0.12], [0.06, -0.115], [0.064, 0.0], [0.07, 0.1], [0.066, 0.12], [0, 0.125]]), mats.boots, 0, -0.27, 0);
    add(knee, new THREE.TorusGeometry(0.066, 0.012, 8, 24).rotateX(Math.PI / 2), mats.jacket, 0, -0.15, 0); // boot band
    const ankle = joint(knee, 0, -0.42, 0);
    add(ankle, capsule(0.05, 0.23).rotateX(Math.PI / 2).scale(1, 0.85, 1), mats.boots, 0, -0.03, -0.05);
    add(ankle, new THREE.SphereGeometry(0.06, 18, 12).scale(0.9, 0.3, 2.0), mats.soles, 0, -0.068, -0.05, { outline: false });
    add(ankle, capsule(0.008, 0.14).rotateX(Math.PI / 2), mats.glow, side * 0.05, -0.03, -0.05, { outline: false });
    return { hip, knee, ankle };
  };
  J.legL = leg(-1);
  J.legR = leg(1);

  return { root, joints: J, mats };
}
