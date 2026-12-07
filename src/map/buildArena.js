import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gridTexture, panelTexture, wallRunTextures, padTexture, facadeTexture, asphaltTexture } from './textures.js';

// Turns layout data (arenaLayout.js) into meshes plus the collision and
// gameplay data the movement controller will read later:
//
//   colliders       axis-aligned boxes: { box: THREE.Box3, kind, wallRun, mesh }
//   walkables       meshes to raycast against for ground detection (boxes + ramps)
//   wallRunSurfaces the subset of colliders tagged as wall-run surfaces
//   jumpPads        { position: Vector3, radius, launch: Vector3 }
//   spawns          per team: { position: Vector3, yaw }
//
// Nothing here moves the player; it only describes the world.

const TEXTURE_TILE = 4; // meters covered by one texture repeat

export const TEAM_COLORS = {
  blue: new THREE.Color('#3d7bff'),
  red: new THREE.Color('#ff4141'),
};

// BoxGeometry with UVs in world meters, so textures keep a constant scale
// on every box regardless of its size.
function worldUVBox(w, h, d) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  // Face order in BoxGeometry: +x, -x, +y, -y, +z, -z (4 vertices each).
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, (uv.getX(idx) * dims[f][0]) / TEXTURE_TILE, (uv.getY(idx) * dims[f][1]) / TEXTURE_TILE);
    }
  }
  return geo;
}

function createMaterials() {
  const grid = gridTexture();
  const panel = panelTexture();
  const wallRun = wallRunTextures();
  const pad = padTexture();
  const facade = facadeTexture();
  const asphalt = asphaltTexture();
  const paving = gridTexture('#ffffff', '#d5d9df', '#c3c9d1');
  const cache = new Map();

  const base = {
    floor: () => new THREE.MeshStandardMaterial({ map: grid, color: '#e4e8ee', roughness: 0.9 }),
    wall: () => new THREE.MeshStandardMaterial({ map: panel, color: '#9aa2ad', roughness: 0.8 }),
    structure: () => new THREE.MeshStandardMaterial({ map: panel, color: '#d7dbe1', roughness: 0.7 }),
    pillar: () => new THREE.MeshStandardMaterial({ map: panel, color: '#f2f3f5', roughness: 0.6 }),
    cover: () => new THREE.MeshStandardMaterial({ map: grid, color: '#f0b54a', roughness: 0.75 }),
    platform: () => new THREE.MeshStandardMaterial({ map: grid, color: '#c9ced6', roughness: 0.8 }),
    catwalk: () => new THREE.MeshStandardMaterial({ map: grid, color: '#c9ced6', roughness: 0.6, metalness: 0.2 }),
    ramp: () => new THREE.MeshStandardMaterial({ map: grid, color: '#bfc6d0', roughness: 0.8 }),
    // City street (Skyline Street).
    road: () => new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95 }),
    sidewalk: () => new THREE.MeshStandardMaterial({ map: paving, color: '#d9dce1', roughness: 0.9 }),
    building: () => new THREE.MeshStandardMaterial({ map: facade, roughness: 0.75 }),
    roof: () => new THREE.MeshStandardMaterial({ map: paving, color: '#c4c9d0', roughness: 0.9 }),
    roofkit: () => new THREE.MeshStandardMaterial({ map: panel, color: '#b9c0c9', roughness: 0.6, metalness: 0.3 }),
    barrier: () => new THREE.MeshStandardMaterial({ map: panel, color: '#e9e9e4', roughness: 0.85 }),
    car: () => new THREE.MeshStandardMaterial({ color: '#c8323b', roughness: 0.35, metalness: 0.4 }),
    van: () => new THREE.MeshStandardMaterial({ color: '#f3f4f6', roughness: 0.4, metalness: 0.2 }),
    route: () => new THREE.MeshStandardMaterial({ map: grid, color: '#f39a2b', roughness: 0.7 }),
    pole: () => new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.5, metalness: 0.6 }),
    wallrun: () =>
      new THREE.MeshStandardMaterial({
        map: wallRun.map,
        emissiveMap: wallRun.emissiveMap,
        emissive: '#22e3ff',
        emissiveIntensity: 1.4,
        roughness: 0.5,
      }),
    pad: () =>
      new THREE.MeshStandardMaterial({
        color: '#1b2230',
        emissiveMap: pad,
        emissive: '#ffffff',
        emissiveIntensity: 2,
      }),
  };

  return (kind, team) => {
    const key = `${kind}:${team ?? ''}`;
    if (!cache.has(key)) {
      const mat = (base[kind] ?? base.structure)();
      if (team) {
        const tint = TEAM_COLORS[team];
        if (kind === 'pad') mat.emissive.copy(tint);
        else mat.color.lerp(tint, 0.45);
      }
      cache.set(key, mat);
    }
    return cache.get(key);
  };
}

const edgeMaterial = new THREE.LineBasicMaterial({ color: '#1d2430', transparent: true, opacity: 0.35 });

// Edge outlines are batched into one draw call (see batchStatic); this only
// marks which meshes get them.
function addEdges(mesh) {
  mesh.userData.edges = true;
}

// Performance: the map is static, so its boxes and ramps are drawn as one
// merged mesh per material (plus one for all edge lines) instead of one
// draw call each. The original meshes stay in the group, hidden, with their
// world matrices up to date: physics and camera raycasts still use them, so
// collision behaves exactly as before.
function batchStatic(group, meshes) {
  group.updateMatrixWorld(true);
  const buckets = new Map(); // material -> { geos, cast }
  const edges = [];
  for (const mesh of meshes) {
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && geo.groups.length ? geo.groups : [{ start: 0, count: geo.attributes.position.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex];
      const part = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) {
        const a = geo.attributes[name];
        part.setAttribute(name, new THREE.BufferAttribute(a.array.slice(g.start * a.itemSize, (g.start + g.count) * a.itemSize), a.itemSize));
      }
      const key = mat;
      if (!buckets.has(key)) buckets.set(key, { geos: [], cast: false });
      const b = buckets.get(key);
      b.geos.push(part);
      b.cast ||= mesh.castShadow;
    }
    if (mesh.userData.edges) edges.push(new THREE.EdgesGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld));
    mesh.visible = false;
  }
  for (const [mat, b] of buckets) {
    const merged = new THREE.Mesh(mergeGeometries(b.geos), mat);
    merged.castShadow = b.cast;
    merged.receiveShadow = true;
    merged.raycast = () => {}; // collisions use the original meshes
    merged.matrixAutoUpdate = false;
    group.add(merged);
  }
  if (edges.length) {
    const lines = new THREE.LineSegments(mergeGeometries(edges), edgeMaterial);
    lines.raycast = () => {};
    lines.matrixAutoUpdate = false;
    group.add(lines);
  }
}

function buildBox(el, material) {
  const [w, h, d] = el.size;
  const mesh = new THREE.Mesh(worldUVBox(w, h, d), material);
  mesh.position.fromArray(el.center);
  const flat = el.kind === 'floor' || el.kind === 'road' || el.kind === 'sidewalk';
  mesh.castShadow = !flat;
  mesh.receiveShadow = true;
  if (!flat && el.kind !== 'building' && el.kind !== 'pole') addEdges(mesh);
  return mesh;
}

// A slab whose top surface runs exactly from `from` to `to`.
function buildRamp(el, material) {
  const from = new THREE.Vector3().fromArray(el.from);
  const to = new THREE.Vector3().fromArray(el.to);
  const dir = to.clone().sub(from);
  const length = dir.length();
  dir.normalize();
  const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(side, dir);

  const mesh = new THREE.Mesh(worldUVBox(length, el.thickness, el.width), material);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, up, side));
  mesh.position.copy(from).add(to).multiplyScalar(0.5).addScaledVector(up, -el.thickness / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addEdges(mesh);
  mesh.userData.slopeDeg = THREE.MathUtils.radToDeg(Math.asin(Math.abs(dir.y)));
  return mesh;
}

function buildPad(el, material) {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(el.radius, el.radius + 0.2, 0.15, 40), material);
  disc.position.y = 0.075;
  disc.receiveShadow = true;
  group.add(disc);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(el.radius * 0.7, 0.06, 8, 40),
    new THREE.MeshBasicMaterial({ color: material.emissive, transparent: true, opacity: 0.8 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.6;
  ring.raycast = () => {};
  group.add(ring);
  group.position.fromArray(el.position);
  group.userData.ring = ring;
  return group;
}

export function buildArena(layout) {
  const group = new THREE.Group();
  group.name = layout.name;
  const material = createMaterials();

  const colliders = [];
  const walkables = [];
  const wallRunSurfaces = [];
  const jumpPads = [];

  for (const el of layout.elements) {
    if (el.type === 'box') {
      // Buildings: window facades on the sides, a plain roof on top.
      const mat = material(el.kind, el.team);
      const roof = material('roof');
      const mesh = buildBox(el, el.kind === 'building' ? [mat, mat, roof, mat, mat, mat] : mat);
      mesh.userData.kind = el.kind;
      group.add(mesh);
      walkables.push(mesh);
      const collider = {
        box: new THREE.Box3().setFromObject(mesh, true),
        kind: el.kind,
        wallRun: el.kind === 'wallrun',
        mesh,
      };
      colliders.push(collider);
      if (collider.wallRun) wallRunSurfaces.push(collider);
    } else if (el.type === 'ramp') {
      const mesh = buildRamp(el, material('ramp', el.team));
      mesh.userData.kind = 'ramp';
      group.add(mesh);
      walkables.push(mesh);
    } else if (el.type === 'pad') {
      const padGroup = buildPad(el, material('pad', el.team));
      group.add(padGroup);
      jumpPads.push({
        position: new THREE.Vector3().fromArray(el.position),
        radius: el.radius,
        launch: new THREE.Vector3().fromArray(el.launch),
        ring: padGroup.userData.ring,
      });
    }
  }

  batchStatic(group, walkables);

  const spawns = {};
  for (const [team, list] of Object.entries(layout.spawns)) {
    spawns[team] = list.map((s) => ({ position: new THREE.Vector3().fromArray(s.position), yaw: s.yaw }));
    for (const s of spawns[team]) {
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.75, 32),
        new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team], side: THREE.DoubleSide }),
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.copy(s.position).add(new THREE.Vector3(0, 0.02, 0));
      marker.raycast = () => {};
      group.add(marker);
    }
  }

  return {
    name: layout.name,
    size: layout.size,
    group,
    colliders,
    walkables,
    wallRunSurfaces,
    jumpPads,
    spawns,
    // Overview orbit: center and size of the map.
    overview: {
      center: new THREE.Vector3().fromArray(layout.overview?.center ?? [0, 2, 0]),
      radius: layout.overview?.radius ?? 72,
      height: layout.overview?.height ?? 46,
    },
    // Teleport points for the number keys: the layout's own list, or the
    // first spawn of each team.
    checkpoints: (layout.checkpoints ?? [layout.spawns.blue[0], layout.spawns.red[0], { position: [0, 6, -5], yaw: 0 }]).map((s) => ({
      position: new THREE.Vector3().fromArray(s.position),
      yaw: s.yaw,
    })),
    update(time) {
      for (const p of jumpPads) {
        const t = (time * 0.8 + p.position.x * 0.01) % 1;
        p.ring.position.y = 0.2 + t * 2.2;
        p.ring.material.opacity = 0.9 * (1 - t);
      }
    },
  };
}
