import * as THREE from 'three';
import { gridTexture, panelTexture, wallRunTextures, padTexture } from './textures.js';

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

function addEdges(mesh) {
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), edgeMaterial);
  lines.raycast = () => {}; // never block ground probes
  mesh.add(lines);
}

function buildBox(el, material) {
  const [w, h, d] = el.size;
  const mesh = new THREE.Mesh(worldUVBox(w, h, d), material);
  mesh.position.fromArray(el.center);
  mesh.castShadow = el.kind !== 'floor';
  mesh.receiveShadow = true;
  if (el.kind !== 'floor') addEdges(mesh);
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
      const mesh = buildBox(el, material(el.kind, el.team));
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
    update(time) {
      for (const p of jumpPads) {
        const t = (time * 0.8 + p.position.x * 0.01) % 1;
        p.ring.position.y = 0.2 + t * 2.2;
        p.ring.material.opacity = 0.9 * (1 - t);
      }
    },
  };
}
