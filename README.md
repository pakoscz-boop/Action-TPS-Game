# Action TPS Game

A browser-based third-person arena shooter built around fast, skill-based
movement (wall runs, dashes, wall-jump chains). Built with
[Three.js](https://threejs.org/) and [Vite](https://vitejs.dev/).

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

## Arena 01: Crossfire Yard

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

- Run, sprint, jump, momentum-preserving air steering.
- **Wall climb:** jump at any wall while holding W to run up it. You get
  about a second of climbing per wall, then you slide down slowly. Let go of
  W to drop off.
- **Mantle:** when the top of the wall comes within reach, you pop up and
  over it automatically. Low walls and cover get vaulted the same way.
- **Wall jump:** press Space while on or touching a wall to kick off it. A
  new wall gives you a fresh climb, so you can chain wall to wall.

## Player and camera

The player is a cel-shaded anime-style humanoid built from smooth rounded shapes
(`src/player/animeModel.js`): toon shading with ink outlines, a painted face,
spiky hair, a team-colored jacket and a weapon holstered on the back.

`src/player/character.js` animates it procedurally from the player's
velocity and grounded state, never the other way round. It blends idle,
an anime "ninja run" (torso pitched far forward, head up, arms swept
straight back, long strides with high knees), strafe and backpedal (legs turn toward the movement
direction while the upper body keeps facing the aim), a ninja leap on
running jumps (torso forward, arms swept back, lead knee up), a knee tuck on
standing jumps, a front flip on sprint jumps and jump-pad launches, a
balanced falling pose, and two landings: a quick knee-bend absorb, and a
three-point hero landing (one knee down, hand on the ground) after big
drops. Tuning values live in `CHARACTER_CONFIG`.

It is seen from an over-the-shoulder third-person camera
(`src/player/thirdPersonCamera.js`) that turns 1:1 with the mouse, pulls in
when a wall gets behind it, and widens the FOV slightly at high speed.
Camera values live in `CAMERA_CONFIG`.

## Controls

| Key | Action |
| --- | ------ |
| Click | Capture mouse and spawn on the Blue deck |
| Mouse | Look |
| W A S D | Move |
| Shift | Sprint / fast fly |
| Space | Jump, or wall jump while on a wall (fly up in free fly) |
| W into a wall (in the air) | Climb the wall |
| C | Fly down in free fly |
| F | Switch between the player and free fly |
| O | Overview orbit |
| 1 / 2 / 3 | Teleport to Blue spawn / Red spawn / center |
| Esc | Release mouse |

Dashes, double jump, slides and horizontal wall runs are next, following
the movement plan.

## Code layout

```
src/
  main.js               renderer, lighting, loop, HUD
  map/arenaLayout.js    the map as plain data (boxes, ramps, pads, spawns)
  map/buildArena.js     data -> meshes, plus colliders and wall-run surfaces
  map/textures.js       procedural textures (no image assets)
  controls/explorer.js  input and modes (player, overview, free fly)
  movement/movementController.js  all player physics: run, jump, climb, wall jump
  movement/movementConfig.js      every movement tuning value
  player/animeModel.js  anime character model and joint hierarchy
  player/character.js   procedural animation (run, jump, land, flip)
  player/thirdPersonCamera.js  over-the-shoulder camera with wall collision
```

`buildArena()` returns `colliders` (axis-aligned boxes tagged with `kind` and
`wallRun`), `walkables` (meshes for ground raycasts, including ramps),
`wallRunSurfaces`, `jumpPads` and `spawns`, ready for the movement controller.
