import * as THREE from 'three';
import { arenaLayout } from './map/arenaLayout.js';
import { buildArena } from './map/buildArena.js';
import { Explorer } from './controls/explorer.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const sky = new THREE.Color('#9ec7ef');
scene.background = sky;
scene.fog = new THREE.Fog(sky, 140, 340);

const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.1, 800);

scene.add(new THREE.HemisphereLight('#e6f2ff', '#5f564c', 1.2));
const sun = new THREE.DirectionalLight('#fff6e8', 2.4);
sun.position.set(45, 90, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 1, far: 260 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun);

const arena = buildArena(arenaLayout);
scene.add(arena.group);

const hud = {
  mode: document.getElementById('hud-mode'),
  pos: document.getElementById('hud-pos'),
  speed: document.getElementById('hud-speed'),
};
document.getElementById('map-name').textContent = arena.name;
document.getElementById('overlay-title').textContent = arena.name;
document.getElementById('overlay').addEventListener('click', () => renderer.domElement.requestPointerLock());

const explorer = new Explorer(camera, renderer.domElement, arena, () => {
  document.body.classList.toggle('locked', explorer.locked);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const timer = new THREE.Timer();
timer.connect(document);
let hudTimer = 0;
renderer.setAnimationLoop((timestamp) => {
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.1);
  const time = timer.getElapsed();
  explorer.update(dt, time);
  arena.update(time);
  renderer.render(scene, camera);

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const s = explorer.status;
    hud.mode.textContent = s.mode;
    hud.pos.textContent = s.position;
    hud.speed.textContent = `${s.speed} m/s`;
  }
});

// Handy for debugging in the browser console.
window.arena = arena;
window.explorer = explorer;
