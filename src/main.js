import * as THREE from 'three';
import { arenaLayout } from './map/arenaLayout.js';
import { buildArena } from './map/buildArena.js';
import { Explorer } from './controls/explorer.js';
import { TouchControls, TOUCH_CONFIG, touchControlsWanted } from './controls/touchControls.js';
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

const explorer = new Explorer(camera, renderer.domElement, arena, () => {
  document.body.classList.toggle('locked', explorer.locked);
});

// Touch screens get on-screen controls that feed the same input as the keys.
const touch = touchControlsWanted()
  ? new TouchControls(explorer, {
      pause: () => explorer.pause(),
      respawn: () => explorer.teleport(arena.spawns.blue[0]),
    })
  : null;
if (touch) explorer.onRelease = () => touch.release();

// Remember whether the last press was a finger, so tapping the menu starts
// touch play (no pointer lock) while a mouse click still locks the mouse.
let lastPointer = 'mouse';
addEventListener('pointerdown', (e) => (lastPointer = e.pointerType), true);
document.getElementById('overlay').addEventListener('click', () => {
  const byTouch = !!touch && (lastPointer !== 'mouse' || touch.mouseDrives);
  if (byTouch && TOUCH_CONFIG.fullscreenOnStart && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
  }
  explorer.start(byTouch);
});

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
  const dt = Math.min(timer.getDelta(), 0.1);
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
      dashDir: explorer.movement.dashDir,
      nearWall: explorer.movement.recentWallAge < 0.1 ? explorer.movement.recentWall : null,
      events: explorer.movement.events,
    });
    character.aim(explorer.pitch);
    explorer.movement.events.length = 0;
  }
  if (playing) {
    const speed = Math.hypot(explorer.velocity.x, explorer.velocity.z);
    const camDist = tpsCamera.update(dt, { position: explorer.position, yaw: explorer.yaw, pitch: explorer.pitch, speed });
    character.object.visible = camDist > CAMERA_CONFIG.hideCharacterBelow;
    character.effects.visible = character.object.visible;
  }
  arena.update(time);
  renderer.render(scene, camera);

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const s = explorer.status;
    hud.mode.textContent = MODE_LABELS[s.mode] ?? s.mode;
    hud.pos.textContent = s.position;
    hud.speed.textContent = `${s.speed} m/s`;
  }
});

// Handy for debugging in the browser console.
window.arena = arena;
window.explorer = explorer;
window.camera = camera;
window.character = character;
window.touch = touch;
