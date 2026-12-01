// Map 02 "Skyline Street": a parkour course down a city street. Pure layout
// data, no rendering code (built by buildArena.js like any map).
//
// Units are meters, +Y up. The street runs along +X from the start (x 0) to
// the finish (x ~200). The road is centered on z = 0 (|z| < 5), sidewalks
// run along both sides (5 < |z| < 8) and building blocks line the street
// from |z| = 8 to |z| = 20, with alleys between some blocks.
//
// Everything is tuned to the movement config: a jump clears about 1.6 m,
// a vault takes obstacles up to 1.55 m, an airborne mantle grabs ledges up
// to 1.25 m above the feet, gaps up to ~5 m are jumpable at run speed, and
// two walls 3 m apart (cyan "wallrun" panels) can be climbed with chained
// wall kicks.
//
// Kinds used here (materials in buildArena.js):
//   floor, road, sidewalk  ground
//   building               block with a window facade; its top is a roof
//   roofkit                AC units, vents, water tanks on roofs
//   barrier                concrete road barriers (vaultable)
//   car, van               parked vehicles
//   route                  amber accents: objects placed as parkour steps
//                          (dumpsters, crates, scaffold decks, planks)
//   pole                   lamp posts and scaffold poles
//   wallrun                cyan wall-kick panels (chimneys)

const box = (kind, x, z, w, d, h, y = 0, extra = {}) => ({
  type: 'box',
  kind,
  center: [x, y + h / 2, z],
  size: [w, h, d],
  ...extra,
});
// Box from x0..x1, z0..z1, y0..y1 (easier for buildings and decks).
const span = (kind, x0, x1, z0, z1, y0, y1, extra = {}) =>
  box(kind, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y1 - y0, y0, extra);
const ramp = (from, to, width, extra = {}) => ({ type: 'ramp', kind: 'ramp', from, to, width, thickness: 0.6, ...extra });

const X0 = -8;
const X1 = 214;

// --------------------------------------------------------------- ground
const ground = [
  span('floor', X0 - 20, X1 + 20, -60, 60, -1, 0),
  span('road', X0, X1, -5, 5, 0, 0.02),
  span('sidewalk', X0, X1, 5, 8, 0, 0.15),
  span('sidewalk', X0, X1, -8, -5, 0, 0.15),
  // End walls close the street.
  span('building', X0 - 2, X0, -20, 20, 0, 18),
  span('building', X1, X1 + 2, -20, 20, 0, 18),
];

// --------------------------------------------------------------- buildings
// North side (+z) and south side (-z). Heights set the rooftop route.
const N = (x0, x1, h) => span('building', x0, x1, 8, 20, 0, h);
const S = (x0, x1, h) => span('building', x0, x1, -20, -8, 0, h);
const buildings = [
  N(X0, 40, 14), // start block
  N(44, 96, 6.5), // long low roof, reached by the scaffold
  N(100, 124, 7.5), // across a 4 m gap
  N(124, 150, 7.5), // the plank bridge starts here
  N(150, X1, 16), // tall end block
  S(X0, 30, 10),
  S(33.6, 70, 7.5), // reached by the alley chimney
  S(70, 110, 5), // drop down
  S(110, 150, 7.5), // the plank bridge lands here
  S(150, 172, 4.5), // step down toward the street
  S(178, X1, 10), // finish roof, reached by the last chimney
];

// --------------------------------------------------------------- section A: start (x 0..40)
const sectionA = [
  // Jersey barriers across the road: vault them at speed.
  ...[-3, 0, 3].map((z) => box('barrier', 14, z, 0.6, 2.6, 0.95)),
  // Parked cars: deep obstacles, mantle on and run over the roof.
  box('car', 24, -2.6, 4.2, 1.9, 1.45),
  box('car', 27, 2.6, 4.2, 1.9, 1.45),
  // Crates on the sidewalk.
  box('route', 20, -6.6, 1.4, 1.4, 1.2, 0.15),
  // Dumpster under the scaffold: the way up.
  box('route', 37, 6.6, 2.2, 1.6, 1.35, 0.15),
];

// --------------------------------------------------------------- section B: scaffold + chimney (x 40..70)
const sectionB = [
  // Scaffold along the north facade: lower deck 3 m, upper deck 5.4 m.
  span('route', 39, 58, 5.6, 8, 2.75, 3.0),
  span('route', 50, 58, 5.6, 8, 5.15, 5.4),
  box('route', 47.5, 6.8, 1.2, 1.2, 1.1, 3.0), // crate on the lower deck: step to the upper one
  ...[39.2, 45, 50.2, 57.8].map((x) => span('pole', x - 0.08, x + 0.08, 5.6, 5.76, 0.15, 2.75)),
  ...[50.2, 57.8].map((x) => span('pole', x - 0.08, x + 0.08, 5.6, 5.76, 3.0, 5.15)),
  // South alley chimney (x 30..33.6): two cyan panels 3 m apart. Kick up
  // between them and pull up onto the 7.5 m roof of the next block.
  span('wallrun', 30, 30.3, -16, -8, 0, 10),
  span('wallrun', 33.3, 33.6, -16, -8, 0, 7.5),
  // Bus shelter: mantle onto its roof from a run.
  span('route', 46, 54, -7.6, -5.6, 2.45, 2.6),
  ...[46.2, 53.8].map((x) => span('pole', x - 0.08, x + 0.08, -7.6, -7.44, 0.15, 2.45)),
  box('barrier', 60, -2.5, 0.6, 4, 0.95),
  box('barrier', 64, 2.5, 0.6, 4, 0.95),
];

// --------------------------------------------------------------- section C: rooftops (x 70..124)
const sectionC = [
  // North roof (6.5 m): AC units to vault, then the 4 m gap at x 96..100.
  box('roofkit', 70, 13, 1.6, 2.4, 1.2, 6.5),
  box('roofkit', 82, 11, 1.6, 2.4, 1.2, 6.5),
  box('roofkit', 88, 16, 3, 3, 2.4, 6.5), // water tank block
  // South roof (5 m): vents and a raised skylight.
  box('roofkit', 80, -13, 1.6, 2.4, 1.2, 5),
  span('roofkit', 92, 100, -16, -11, 5, 6.2),
  // Street: a van to mantle onto, more barriers.
  box('van', 76, 2.6, 5.5, 2.1, 2.4),
  box('car', 90, -2.6, 4.2, 1.9, 1.45),
  ...[-3, 3].map((z) => box('barrier', 104, z, 0.6, 2.6, 0.95)),
  // From the 5 m south roof back up to 7.5 m: a crate stack by the wall.
  box('route', 108.5, -12, 2.4, 2, 1.3, 5),
  box('roofkit', 116, 13, 1.6, 2.4, 1.2, 7.5),
];

// --------------------------------------------------------------- section D: bridge (x 124..150)
const sectionD = [
  // Plank across the street at roof height (1.2 m wide), north to south.
  span('route', 135.4, 136.6, -8, 8, 7.2, 7.5),
  // Billboard on the south roof: a tall wall to kick off.
  span('wallrun', 140, 146, -16.3, -16, 7.5, 12),
  box('roofkit', 128, -12, 1.6, 2.4, 1.2, 7.5),
  // Street below the bridge.
  box('car', 133, 2.6, 4.2, 1.9, 1.45),
  box('van', 142, -2.6, 5.5, 2.1, 2.4),
];

// --------------------------------------------------------------- section E: descent and finish (x 150..214)
const sectionE = [
  // From the 7.5 m roof drop to 4.5, then down a crate stair to the street.
  box('route', 168.5, -6.7, 1.6, 1.6, 2.6, 0.15),
  box('route', 166.6, -6.7, 1.6, 1.6, 1.2, 0.15),
  ...[-3, 0, 3].map((z) => box('barrier', 182, z, 0.6, 2.6, 0.95)),
  box('car', 190, 2.6, 4.2, 1.9, 1.45),
  // Last chimney: a free-standing panel 3 m from the finish block's west face.
  span('wallrun', 174.7, 175, -16, -8, 0.15, 11.5),
];

// Lamp posts along both sidewalks.
const lamps = [];
for (let x = 10; x < X1; x += 22) for (const z of [-5.6, 5.6]) lamps.push(span('pole', x - 0.12, x + 0.12, z - 0.12, z + 0.12, 0.15, 5));

// --------------------------------------------------------------- spawns
const START = { position: [2, 0.15, 0], yaw: -Math.PI / 2 }; // facing +X down the street
const FINISH = { position: [192, 10, -14], yaw: -Math.PI / 2 };

export const streetLayout = {
  name: 'Skyline Street',
  size: { x: X1 - X0, z: 40 },
  overview: { center: [103, 4, 0], radius: 120, height: 70 },
  elements: [...ground, ...buildings, ...sectionA, ...sectionB, ...sectionC, ...sectionD, ...sectionE, ...lamps],
  // blue = start, red = finish (keys 1 and 2 teleport there).
  spawns: { blue: [START], red: [FINISH] },
  // Number keys 1..9 teleport to these.
  checkpoints: [
    START,
    FINISH,
    { position: [36, 0.15, 3], yaw: -Math.PI / 2 }, // 3: before the scaffold
    { position: [31.8, 0.15, -6], yaw: 0 }, // 4: alley chimney (facing into it)
    { position: [60, 6.5, 13], yaw: -Math.PI / 2 }, // 5: north rooftops
    { position: [136, 7.5, 12], yaw: 0 }, // 6: plank bridge (facing south)
    { position: [168, 0.15, -2], yaw: -Math.PI / 2 }, // 7: finish chimney
  ],
};
