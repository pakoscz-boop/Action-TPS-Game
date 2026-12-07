# Action TPS Game

A browser-based third-person parkour game built around fast, skill-based
movement (vaults, mantles, dashes, wall-jump chains, rooftop runs). Built with
[Three.js](https://threejs.org/) and [Vite](https://vitejs.dev/).

## Play it

**[Play in the browser](https://pakoscz-boop.github.io/Action-TPS-Game/)**
(GitHub Pages, served from `docs/index.html`). Or download
[`docs/index.html`](docs/index.html) and double-click it; it runs offline.

To refresh the playable build after changes:

```bash
npm run build:single && cp dist/crossfire-yard.html docs/index.html
```

## Running it

```bash
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

To get one self-contained HTML5 file that runs by double-clicking it, no
server needed:

```bash
npm run build:single   # writes dist/crossfire-yard.html
```

## Map 01: Skyline Street (default)

A parkour course down a city street (`src/map/streetLayout.js`), about
200 m from the start (blue ring) to the finish roof (red ring). The ground
route vaults road barriers and mantles over parked cars and vans; the high
route climbs a dumpster onto a two-level scaffold and up to the north
rooftops, runs past roof units, jumps a 4 m gap between buildings, crosses a
plank bridge over the street, drops roof by roof back to the street, and
ends with a wall-kick chimney up to the finish roof. Cyan panels mark
wall-kick surfaces (two of them form chimneys you climb by kicking between
them), amber objects are placed as parkour steps. Number keys jump to
checkpoints: 1 start, 2 finish, 3 scaffold, 4 alley chimney, 5 north
rooftops, 6 plank bridge, 7 finish chimney. M switches maps; `?map=yard`
in the URL opens the arena instead.

Every segment is checked by a scripted run against the real movement
controller: barrier vault, car mantle, dumpster and scaffold climb, roof
pull-up, both chimney climbs, the rooftop gap, the plank and the crate step.

## Map 02: Crossfire Yard

The first map. 120 m by 80 m, point-symmetric so both teams get identical
routes. Blue spawns on the west (-X), Red on the east (+X).

Rough top view (not to scale):

```
 z=-40 +------------------- wall-run wall (full length) -------------------+
       |          ============== catwalk, 7 m ==============               |
       |  ramp/       (pad)                              (pad)    \ramp    |
       |              ######## lane wall ####    #### lane wall ########   |
       |                 ##### chain wall   P      P   chain wall #####    |
  BLUE |  [deck 4m] ramp>   cover   [center 6m]   cover   <ramp [deck 4m]  | RED
       |                 ##### chain wall   P      P   chain wall #####    |
       |              ######## lane wall ####    #### lane wall ########   |
       |  ramp\       (pad)                              (pad)    /ramp    |
       |          ============== catwalk, 7 m ==============               |
 z=+40 +------------------- wall-run wall (full length) -------------------+
       x=-60                                                         x=+60
   P = wall-jump pillar   (pad) = jump pad up to the catwalk
```

**Layers of height**

| Height | What's there |
| ------ | ------------ |
| 0 m    | Middle lane and two side lanes, crates and low walls for cover |
| 4 m    | Spawn decks, with a ramp down the middle and ramps up to the catwalks |
| 6 m    | Center platform, reached by two 27° ramps, open underneath |
| 7 m    | Catwalks along both side lanes, full length, partial cover on the inner edge |
| 10 m   | Tops of the wall-jump pillars near the center |

**Movement surfaces** (glowing cyan bands with chevrons)

- Long side walls: 120 m of uninterrupted wall-run along both edges.
- Lane walls: 20 m x 8 m walls separating the middle lane from the side lanes.
- Chain corridors: a 7 m inner wall runs parallel to each lane wall, 6 m apart,
  for wall-to-wall jump chains that exit into the middle lane.
- Pillars: 10 m columns in pairs near the center for wall-jump climbs.
- Jump pads in the side lanes launch you up onto the catwalks.

## Movement

All player movement goes through one controller,
`src/movement/movementController.js`, on a fixed 120 Hz timestep. Every
tuning value is in `src/movement/movementConfig.js`.

- Run, sprint, jump, momentum-preserving air steering. On the ground you
  accelerate with `ground.accel`, stop with `ground.decel` once you let go,
  and speed above the run target (after a dash or a fast landing) bleeds off
  slowly (`ground.momentumDecay`), so momentum carries into the next move.
- **Dash:** Q, or double-tap a direction key. A 0.17 s burst at 19 m/s in
  the input direction (camera relative; forward with no input), then you
  keep 11 m/s in that direction. Works on the ground and once in the air
  (an air dash pauses the fall briefly; landing or a wall kick gives it
  back). Jumping mid-dash cancels it into a jump that keeps the speed, and
  dashing into a wall then pressing Space wall-kicks with the dash's
  momentum (a "wall dash"). Values are in the `dash` section of the config.
- **Walls are not climbable** (climbing code stays in, switched off with
  `climb.enabled` in the config).
- **Vault and mantle are on Space.** Next to an obstacle or ledge in front
  of you (within `parkour.detectDistance`), press Space. Low, thin obstacles
  (up to 1.55 m high, 1.6 m deep) are **vaulted**, chase-game style: at a
  run it is a fast vault (both hands slap onto the top, the legs tuck and
  sweep over together past one side, low along the obstacle, and you land
  leaning forward and keep your speed); slower than `fastVaultSpeed` it is a
  step-over (hands plant, one foot steps onto the top and over). Pressing
  early while running at it keeps you running and starts the vault at the
  plant distance, right at the obstacle. Deep or taller
  ones are **mantled**: hands on the edge, pull, press up with the knee
  driving onto the top, step in. From standing you can mantle ledges up to
  2.5 m; in the air, anything within 1.4 m above your feet. A press up to
  0.15 s early still counts (jump early and the mantle catches the ledge).
  Without the press you simply run into the obstacle. The move follows a
  path computed from the obstacle (`traverseStep` in the controller) and the
  animation is timed to that same path, so hands, feet and body line up with
  the geometry. In the air, a mantle takes priority over a wall kick when a
  ledge is in reach.
- **Wall kick (S4 League style):** jump, get near any vertical surface (wall,
  pillar, crate, platform side) and press Space again. Your horizontal
  velocity is reflected off the wall's normal, part of it is kept
  (`momentumRetention`), a push straight off the wall (`launchStrength`) and
  a strong upward impulse (`verticalImpulse`) are added. A head-on approach
  launches you straight back, a diagonal one launches you diagonally, and an
  inside corner kicks you out along the corner's bisector. Surfaces are found
  all around the body from each box's closest point (not just in front),
  only vertical faces count, a press up to `inputBuffer` early still kicks,
  and a wall you just drifted out of reach of still counts for
  `contactGrace`. There is a short contact moment (`anticipation`, 35 ms) on
  the wall before the launch, one kick per press, a tiny global `cooldown`,
  and the same surface can't be kicked again for `sameWallDelay`, so chains
  go wall to wall. Right after a kick, air steering is stronger
  (`airControl`) and holding back toward the wall can't cancel the launch.
  All values are in the `wallJump` section of `movementConfig.js`.
- **Wall run (Mirror's Edge style):** run at a wall at an angle, jump, and
  keep Space held as you reach it. If you are moving along the wall at
  `minSpeed` or more (and not more head-on than `maxApproachAngle`), you run
  along it: a step up the wall (`startUpSpeed`), then a rising and sinking
  arc under reduced gravity (`gravityScale`) for up to `maxDuration`, with
  speed settling toward `speed`. Release Space to leap off up and away from
  the wall, keeping your run speed (`jumpUp`, `jumpOut`, `jumpCarry`). Push
  away from the wall or dash to drop off; running past the wall's end drops
  you with your speed. You can leap from one wall to a wall run on the
  opposite one (hold Space again in the air before you reach it), but the
  same wall only once until you land. A press right at the wall is still a
  wall kick: the run needs Space held from before the contact. The body
  rolls about 23° off the wall so the feet run on it, the near arm trails
  toward the wall, the outer arm pumps, and the camera tilts slightly away
  from the wall. Values are in the `wallRun` section of `movementConfig.js`
  (animation: `wallRunPose` in `poses.js`, `wallRun*` in `CHARACTER_CONFIG`;
  camera tilt: `wallRunRoll`).

## Player and camera

The player is an anime swordsman built from smooth, seamless shapes
(`src/player/animeModel.js`): silver-blue layered hair (crown, bangs, sides,
back and an ahoge, each a group of tapered strands), a sculpted head with a
painted anime face that blinks, a long blue kimono-style coat with a cross
collar, a purple sash tied at the back, wide kimono sleeves over a black
turtleneck, black gloves, slim trousers and lace-up boots, and a weapon on
the back. The coat skirt is a cloth simulation with a front opening, leg
collisions and air drag; the wide sleeves hang from their own pivots and
swing toward gravity; every hair layer sways on its own spring. There are no
outlines; the character gets soft studio reflections (set up in
`src/main.js`).

`src/player/character.js` animates it procedurally from the player's
velocity, grounded state and movement events, never the other way round:

- Gaits blend by speed. Walking and normal WASD movement use a light, agile
  fighting stance built for dodging: up on the balls of the feet with a
  springy bounce on every step, quick short steps with the feet apart, and
  free, relaxed arms that swing opposite the legs (elbows bending more on the
  forward swing, open hands trailing, the chest counter-rotating). Normal speed is a faster, springier
  version tipped into the movement. Sprinting is the anime ninja run. The
  stance foot is kept planted by lowering the hips to match the bent knees.
- Body language: legs turn toward the movement direction while the upper body
  keeps facing the aim, the body leans into acceleration, rocks back when
  stopping and banks into turns.
- Jumps: a leg-powered take-off (a quick dip into the knees, both legs
  driving straight with the toes pointed while the feet stay planted for the
  push, arms whipping up, then the lead knee bouncing up), ninja leap, knee
  tuck, front flips, falling, landings (knee-bend
  absorb, three-point hero landing), and parkour clips: a one-handed speed
  vault that alternates sides, a pull-up mantle with the knee driving
  onto the ledge, and a wall kick: the body meets the wall facing it, plants a
  foot high on the wall and coils (held at the wall for the plant), then the
  leg drives straight and the arms whip up as it springs off, turning to face
  the new direction with the other knee driving up. The kicking leg
  alternates on wall-jump chains. While airborne beside a wall, the near arm
  reaches out toward it and the head glances at it, so you can see a kick is
  available.
- Dash: the body turns into the dash, dips to load, then throws itself low
  and forward off the back leg with the arms swept back and flat hands,
  skims with the legs gathered, and catches itself on a planted lead leg as
  the guard comes back up. Dashes backward are a back hop instead (chest up,
  legs reaching back, arms forward). A faint team-colored speed-line trail
  and a dust kick mark the burst.
- Organic, not robotic: arms trail the legs, elbows trail the shoulders and
  hands trail the elbows (overlapping action); arms cross the body and
  forearms twist as they swing; legs swing forward faster than they push back;
  the left and right sides differ slightly; the neck cancels torso sway so the
  head stays level; and a faint drift keeps the body from ever being
  perfectly still.
- Follow-through: springs make the arms drag on a start, swing on after a
  stop, trail through turns and flare out on a landing, then settle with a
  small overshoot.
- Every joint eases toward its target at its own rate (legs snappy, arms and
  head looser), so transitions never snap.
- Hands (`src/player/hands.js`): a gloved palm, four fingers with three
  joints each and an opposable thumb, in fingerless gloves. The animator picks
  a hand shape for each action (relaxed while walking, a loose fist while
  jogging, flat blades in the ninja run, open for jumps, vaults and hero
  landings, a grip while climbing). Every finger joint is a damped spring
  pushed by the hand's acceleration and by gravity, so fingers trail and flick
  as the arms swing, droop when the palm faces down and bounce on landings,
  with joint limits and the fingertips moving most.
- Secondary motion in `src/player/effects.js`: the coat cloth (carried with
  the body every frame, so it never tears away at speed or at low frame
  rates), dust puffs on landings, vaults, dashes and hard footfalls, and the
  dash trail.

Gait and animation tuning lives in `CHARACTER_CONFIG`, poses in
`src/player/poses.js`.

It is seen from an over-the-shoulder third-person camera
(`src/player/thirdPersonCamera.js`) that turns 1:1 with the mouse, pulls in
when a wall gets behind it, and widens the FOV slightly at high speed.
Camera values live in `CAMERA_CONFIG`.

## Performance

Built to hold the monitor's refresh rate (144 Hz included) on a mid-range GPU:

- **Batched map:** the static map is drawn as one merged mesh per material plus
  one for all edge lines. The original boxes stay hidden in the scene for
  collisions and camera rays, so movement is unchanged. Draw calls on Skyline
  Street went from 491 to about 155.
- **Merged character parts:** parts that hang off the same joint and share a
  material are merged (130 meshes down to 80, each also drawn in the shadow pass).
- **Adaptive resolution:** the refresh rate is measured at start. When frames
  miss it, the render scale drops in 0.1 steps (down to 55%); after clean
  stretches it steps back up. It does not lower resolution when the CPU is the
  bottleneck. `?res=fixed` turns it off. Settings: `RES` in `src/main.js`.
- The renderer asks the browser for the high-performance GPU.

Frame rate still depends on the hardware and browser. Very slow GPUs settle at
the lowest render scale below the target.

## Controls

| Key | Action |
| --- | ------ |
| Click | Capture mouse and spawn on the Blue deck |
| Mouse | Look |
| W A S D | Move |
| Shift | Sprint / fast fly |
| Space | Jump; in the air against a wall, press to wall kick or hold (from before contact) to wall run, release to leap off (fly up in free fly) |
| Q / double-tap W A S D | Dash (once in the air) |
| V / hold Left Alt | Free look: the mouse orbits the camera 360° around the character while you keep moving in the old direction; scroll to zoom |
| T | Slow motion (quarter speed) on/off, for watching animations |
| C | Walk (hold); fly down in free fly |
| F | Switch between the player and free fly |
| O | Overview orbit |
| Touch (phones/tablets) | Left thumb: move stick (edge = sprint, light = walk); right thumb: drag to look; JUMP (also vault, mantle, wall kick; hold for wall run), DASH; top right: free look, restart, map. Add `?touch` to the URL to force it on. |
| 1 – 9 | Teleport to checkpoints (street: start, finish, sections; arena: spawns, center) |
| M | Switch map |
| Esc | Release mouse |

Slides are next, following the movement plan.

## Code layout

```
src/
  main.js               renderer, lighting, loop, HUD
  map/streetLayout.js   Skyline Street parkour course as plain data
  map/arenaLayout.js    Crossfire Yard arena as plain data (boxes, ramps, pads, spawns)
  map/buildArena.js     data -> meshes, plus colliders and wall-run surfaces
  map/textures.js       procedural textures (no image assets)
  controls/explorer.js  input and modes (player, overview, free fly)
  movement/movementController.js  all player physics: run, jump, dash, vault, mantle, wall jump
  movement/movementConfig.js      every movement tuning value
  player/animeModel.js  anime character model and joint hierarchy
  player/character.js   procedural animator (gaits, jumps, landings, parkour)
  player/hands.js       finger shapes and finger spring physics
  player/poses.js       pose library and parkour keyframe clips
  player/effects.js     coat cloth, dust puffs, dash trail
  player/thirdPersonCamera.js  over-the-shoulder camera with wall collision
```

`buildArena()` returns `colliders` (axis-aligned boxes tagged with `kind` and
`wallRun`), `walkables` (meshes for ground raycasts, including ramps),
`wallRunSurfaces`, `jumpPads` and `spawns`, ready for the movement controller.
