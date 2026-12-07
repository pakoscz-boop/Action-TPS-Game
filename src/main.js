import * as THREE from 'three';
import { arenaLayout } from './map/arenaLayout.js';
import { streetLayout } from './map/streetLayout.js';
import { buildArena } from './map/buildArena.js';
import { Explorer } from './controls/explorer.js';
import { TouchControls, isTouchDevice } from './controls/touchControls.js';
import { createCharacter } from './player/character.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ThirdPersonCamera, CAMERA_CONFIG } from './player/thirdPersonCamera.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const sky = new THREE.Color('#a9d0f2');
scene.background = sky;
scene.fog = new THREE.Fog(sky, 140, 340);

// Gradient sky dome: deep blue overhead fading to a pale horizon.
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(500, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color('#3f86e0') }, horizon: { value: new THREE.Color('#d7ecfb') } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vDir; void main() { float t = pow(clamp(vDir.y, 0.0, 1.0), 0.55); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }',
  }),
);
skyDome.raycast = () => {};
scene.add(skyDome);

const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.1, 1200);

scene.add(new THREE.HemisphereLight('#e6f2ff', '#5f564c', 1.2));
const sun = new THREE.DirectionalLight('#fff6e8', 2.4);
sun.position.set(45, 90, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
// The shadow box follows the player (see the loop), so any map size gets
// sharp shadows around the action.
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
const SUN_OFFSET = new THREE.Vector3(45, 90, 30);
scene.add(sun.target);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun);

// Maps: M cycles them; ?map=yard or ?map=street picks one at load.
const MAPS = [streetLayout, arenaLayout];
const MAP_KEYS = { street: 0, yard: 1 };
let mapIndex = MAP_KEYS[new URLSearchParams(location.search).get('map')] ?? 0;
let arena = buildArena(MAPS[mapIndex]);
scene.add(arena.group);

const hud = {
  mode: document.getElementById('hud-mode'),
  pos: document.getElementById('hud-pos'),
  speed: document.getElementById('hud-speed'),
};
document.getElementById('map-name').textContent = arena.name;
document.getElementById('overlay-title').textContent = arena.name;
document.getElementById('overlay').addEventListener('click', () => explorer.start());

const explorer = new Explorer(camera, renderer.domElement, arena, () => {
  document.body.classList.toggle('locked', explorer.locked);
});
if (isTouchDevice() || new URLSearchParams(location.search).has('touch')) explorer.touch = new TouchControls(explorer);

const character = createCharacter('blue');
scene.add(character.object);
// Soft studio reflections on the character only, so skin, hair and cloth
// read as smooth, rounded surfaces instead of flat shapes.
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const intensity = { skin: 0.55, hair: 0.6, hairShade: 0.6, boots: 0.8, gloves: 0.7 };
  for (const [name, m] of Object.entries(character.mats)) {
    if (!m.isMeshStandardMaterial) continue;
    m.envMap = envMap;
    m.envMapIntensity = intensity[name] ?? 0.45;
  }
}
scene.add(character.effects);
const tpsCamera = new ThirdPersonCamera(camera, arena.walkables);
explorer.onTeleport = () => tpsCamera.snap();
explorer.onSwitchMap = () => {
  scene.remove(arena.group);
  mapIndex = (mapIndex + 1) % MAPS.length;
  arena = buildArena(MAPS[mapIndex]);
  scene.add(arena.group);
  tpsCamera.obstacles = arena.walkables;
  explorer.setArena(arena);
  document.getElementById('map-name').textContent = arena.name;
  document.getElementById('overlay-title').textContent = arena.name;
  window.arena = arena;
};
// Stand the character on the Blue spawn while the overview orbits.
explorer.position.copy(arena.spawns.blue[0].position);
explorer.yaw = arena.spawns.blue[0].yaw;
camera.fov = CAMERA_CONFIG.baseFov;
camera.updateProjectionMatrix();

const MODE_LABELS = { overview: 'overview', fly: 'free fly', walk: 'third person' };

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
  const dt = Math.min(timer.getDelta(), 0.1) * explorer.timeScale;
  const time = timer.getElapsed();
  explorer.update(dt, time);
  const playing = explorer.mode === 'walk';
  character.object.visible = explorer.mode !== 'fly';
  character.effects.visible = character.object.visible;
  if (explorer.mode !== 'fly') {
    character.update(dt, {
      position: explorer.position,
      velocity: explorer.velocity,
      grounded: explorer.grounded || explorer.mode === 'overview',
      yaw: explorer.yaw,
      climbing: explorer.movement.climbing,
      wallNormal: explorer.movement.wallNormal,
      launch: explorer.movement.launch,
      dashing: explorer.movement.dashing,
      traverse: explorer.movement.traverse,
      dashDir: explorer.movement.dashDir,
      nearWall: explorer.movement.recentWallAge < 0.1 ? explorer.movement.recentWall : null,
      events: explorer.movement.events,
    });
    character.aim(explorer.pitch);
    explorer.movement.events.length = 0;
  }
  if (playing) {
    const speed = Math.hypot(explorer.velocity.x, explorer.velocity.z);
    const camDist = explorer.freeLook
      ? tpsCamera.orbit(dt, { position: explorer.position, ...explorer.orbit }) + 1 // orbit never hides the character
      : tpsCamera.update(dt, { position: explorer.position, yaw: explorer.yaw, pitch: explorer.pitch, speed });
    character.object.visible = camDist > CAMERA_CONFIG.hideCharacterBelow;
    character.effects.visible = character.object.visible;
  }
  // Keep the sun's shadow box centered on the player.
  const focus = explorer.mode === 'overview' ? arena.overview.center : explorer.position;
  sun.target.position.set(Math.round(focus.x), 0, Math.round(focus.z));
  sun.position.copy(sun.target.position).add(SUN_OFFSET);
  arena.update(time);
  renderer.render(scene, camera);

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const s = explorer.status;
    document.body.classList.toggle('freelook', explorer.freeLook);
    hud.mode.textContent = (explorer.freeLook ? 'free look' : MODE_LABELS[s.mode] ?? s.mode) + (explorer.timeScale !== 1 ? ' · slow-mo' : '');
    hud.pos.textContent = s.position;
    hud.speed.textContent = `${s.speed} m/s`;
  }
});

// Handy for debugging in the browser console.
window.arena = arena;
window.explorer = explorer;
window.camera = camera;
window.character = character;
