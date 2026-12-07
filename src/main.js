import * as THREE from 'three';
import { arenaLayout } from './map/arenaLayout.js';
import { streetLayout } from './map/streetLayout.js';
import { buildArena } from './map/buildArena.js';
import { Explorer } from './controls/explorer.js';
import { TouchControls, isTouchDevice } from './controls/touchControls.js';
import { createCharacter } from './player/character.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ThirdPersonCamera, CAMERA_CONFIG } from './player/thirdPersonCamera.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });

// Adaptive resolution: the render scale drops a step when frames miss the
// display's refresh interval and creeps back up when there is headroom, so
// the frame rate holds at the monitor's rate (144 Hz included) on slower
// GPUs. ?res=fixed turns it off.
const RES = {
  enabled: new URLSearchParams(location.search).get('res') !== 'fixed',
  max: Math.min(devicePixelRatio, 2),
  min: Math.min(devicePixelRatio, 2) * 0.55,
  step: 0.1,
  window: 1, // seconds per measurement window
  slow: 1.12, // average frame slower than refresh x this: step down
  clean: 1.04, // average within refresh x this counts as a clean window
  raiseAfter: 4, // clean windows before trying a step up
  cpuBound: 0.85, // CPU work above refresh x this: lowering resolution cannot help
};
const REFRESH_RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360];
const res = { ratio: RES.max, hz: 60, frames: 0, fast: 0, t: 0, cpu: 0, clean: 0, raiseWait: RES.raiseAfter, lastRaise: false };
renderer.setPixelRatio(res.ratio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.getElementById('app').appendChild(renderer.domElement);
// The display's refresh rate, measured from requestAnimationFrame before the
// game starts rendering (so a slow GPU cannot hide it), then snapped to a
// standard rate.
function measureRefresh() {
  return new Promise((resolve) => {
    const ts = [];
    const start = performance.now();
    const tick = (t) => {
      ts.push(t);
      // At most ~0.4 s, so the game never waits long to appear.
      if (ts.length < 24 && performance.now() - start < 400) return requestAnimationFrame(tick);
      const d = ts.slice(3).map((v, i, a) => (i ? v - a[i - 1] : null)).slice(1).sort((x, y) => x - y);
      resolve(d.length >= 4 ? snapHz(1000 / d[Math.floor(d.length / 2)]) : 60);
    };
    requestAnimationFrame(tick);
  });
}
function snapHz(fps) {
  return REFRESH_RATES.find((hz) => hz >= fps * 0.95) ?? 360;
}
function setRatio(r) {
  res.ratio = Math.round(r * 100) / 100;
  renderer.setPixelRatio(res.ratio);
  renderer.setSize(innerWidth, innerHeight);
}
// frameDt: time since the previous frame; cpuDt: time this side spent on
// update + render submission.
function adaptResolution(frameDt, cpuDt) {
  if (!RES.enabled || !(frameDt > 0) || frameDt > 0.25 || document.hidden) return;
  res.frames++;
  res.t += frameDt;
  if (frameDt < 0.9 / res.hz) res.fast++;
  res.cpu += cpuDt;
  if (res.t < RES.window) return;
  const avg = res.t / res.frames;
  const cpu = res.cpu / res.frames;
  // Most frames beat the assumed refresh: the display is faster than measured.
  if (res.fast > res.frames * 0.5) res.hz = snapHz(1 / avg);
  res.frames = 0;
  res.t = 0;
  res.cpu = 0;
  res.fast = 0;
  const interval = 1 / res.hz;
  if (avg > interval * RES.slow) {
    res.clean = 0;
    if (res.lastRaise) res.raiseWait = Math.min(res.raiseWait * 2, 60); // avoid ping-pong
    res.lastRaise = false;
    if (cpu < interval * RES.cpuBound && res.ratio - RES.step >= RES.min - 1e-6) setRatio(res.ratio - RES.step);
  } else if (avg < interval * RES.clean) {
    res.lastRaise = false;
    if (++res.clean >= res.raiseWait && res.ratio < RES.max) {
      res.clean = 0;
      res.lastRaise = true;
      setRatio(Math.min(RES.max, res.ratio + RES.step));
    }
  } else {
    res.clean = 0;
  }
}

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
let lastFrame = 0;
let lastCpu = 0;
function frame(timestamp) {
  const cpuStart = performance.now();
  if (lastFrame) adaptResolution((timestamp - lastFrame) / 1000, lastCpu);
  lastFrame = timestamp;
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
      wallRun: explorer.movement.wallRun,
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
      : tpsCamera.update(dt, { position: explorer.position, yaw: explorer.yaw, pitch: explorer.pitch, speed, wallNormal: explorer.movement.wallRun?.normal });
    character.object.visible = camDist > CAMERA_CONFIG.hideCharacterBelow;
    character.effects.visible = character.object.visible;
  }
  // Keep the sun's shadow box centered on the player.
  const focus = explorer.mode === 'overview' ? arena.overview.center : explorer.position;
  sun.target.position.set(Math.round(focus.x), 0, Math.round(focus.z));
  sun.position.copy(sun.target.position).add(SUN_OFFSET);
  arena.update(time);
  renderer.render(scene, camera);
  lastCpu = (performance.now() - cpuStart) / 1000;

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const s = explorer.status;
    document.body.classList.toggle('freelook', explorer.freeLook);
    hud.mode.textContent = (explorer.freeLook ? 'free look' : MODE_LABELS[s.mode] ?? s.mode) + (explorer.timeScale !== 1 ? ' · slow-mo' : '');
    hud.pos.textContent = s.position;
    hud.speed.textContent = `${s.speed} m/s`;
  }
}
// Measure the display's refresh rate first, then start the game loop.
measureRefresh().then((hz) => {
  res.hz = hz;
  renderer.setAnimationLoop(frame);
});

// Handy for debugging in the browser console.
window.arena = arena;
window.explorer = explorer;
window.camera = camera;
window.renderer = renderer;
window.res = res;
window.character = character;
