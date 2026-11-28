// Arena 01 "Crossfire Yard" — pure layout data, no rendering code.
//
// Units are meters. +Y is up. The arena is 120 m (X) by 80 m (Z).
// Team Blue spawns at -X, Team Red at +X. The map is point-symmetric:
// every element authored on the Red half is copied to the Blue half by a
// 180° rotation around the center, so both teams get identical routes.
//
// Element kinds:
//   floor      ground plane
//   wall       perimeter wall (not wall-runnable)
//   wallrun    long vertical surface intended for wall-running
//   platform   walkable elevated surface (team tinted)
//   catwalk    high walkway (team tinted)
//   structure  supports and pillars
//   pillar     tall column for wall-jump chains
//   cover      crates and low walls
//   ramp       sloped walkway between levels
//   pad        jump pad (launch velocity in m/s)

export const ARENA_SIZE = { x: 120, z: 80 };
export const WALL_HEIGHT = 14;

const box = (kind, x, z, w, d, h, y = 0, extra = {}) => ({
  type: 'box',
  kind,
  center: [x, y + h / 2, z],
  size: [w, h, d],
  ...extra,
});

const ramp = (from, to, width, extra = {}) => ({
  type: 'ramp',
  kind: 'ramp',
  from,
  to,
  width,
  thickness: 0.6,
  ...extra,
});

const pad = (x, z, launch, extra = {}) => ({
  type: 'pad',
  kind: 'pad',
  position: [x, 0, z],
  radius: 1.6,
  launch,
  ...extra,
});

// Author one element on both sides of the X axis (z and -z).
const bothZ = (make) => [make(1), make(-1)];

// 180° rotation around the Y axis through the arena center.
const rotate = (el) => {
  const flip = ([x, y, z]) => [-x, y, -z];
  const team = el.team === 'red' ? 'blue' : el.team === 'blue' ? 'red' : el.team;
  const out = { ...el, team };
  if (el.center) out.center = flip(el.center);
  if (el.from) out.from = flip(el.from);
  if (el.to) out.to = flip(el.to);
  if (el.position) out.position = flip(el.position);
  if (el.launch) out.launch = flip(el.launch);
  return out;
};

const red = { team: 'red' };

// ---------------------------------------------------------------------------
// Red half (+X). Rotated copy becomes the Blue half.
// ---------------------------------------------------------------------------
const redHalf = [
  // Spawn deck: 4 m high, backed by the end wall.
  box('platform', 52.5, 0, 15, 28, 4, 0, red), // x 45..60, flush with the end wall
  ...bothZ((s) => box('cover', 45.6, 9 * s, 1, 6, 1.2, 4)), // front lip
  box('cover', 56, 0, 2, 2, 2, 4), // spawn crate

  // Deck -> ground, straight down the middle lane.
  ramp([35, 0, 0], [45, 4, 0], 6, red),
  // Deck -> catwalks, one on each side.
  ...bothZ((s) => ramp([48, 4, 14 * s], [48, 7, 28 * s], 4, red)),

  // Catwalks along both side lanes, 7 m high, run the full length.
  ...bothZ((s) => box('catwalk', 25, 30 * s, 50, 4, 0.6, 6.4, red)),
  ...[12, 24, 36].flatMap((x) => bothZ((s) => box('structure', x, 30 * s, 1, 1, 6.4))),
  // Partial cover on the inner catwalk edge.
  ...[17, 33].flatMap((x) => bothZ((s) => box('cover', x, 28.3 * s, 6, 0.6, 1, 7))),

  // Wall-run walls separating the middle lane from the side lanes.
  ...bothZ((s) => box('wallrun', 24, 18 * s, 20, 1, 8)),
  // Inner wall parallel to it, 6 m apart over x 26..34: a wall-to-wall
  // chaining corridor (wall jump back and forth, exit into an air dash).
  ...bothZ((s) => box('wallrun', 32, 12 * s, 12, 1, 7)),

  // Wall-jump pillars near the center.
  ...bothZ((s) => box('pillar', 12, 10 * s, 2, 2, 10)),

  // Middle lane cover.
  box('cover', 16, 0, 1, 6, 1.4),
  ...bothZ((s) => box('cover', 28, 5 * s, 2.5, 2.5, 2.5)),
  box('cover', 28, 5, 1.5, 1.5, 1.5, 2.5), // stacked crate
  box('cover', 4.5, 0, 1, 4, 1.2, 6), // on top of the center platform

  // Side lane cover.
  ...bothZ((s) => box('cover', 30, 24 * s, 3, 3, 3)),
  ...bothZ((s) => box('cover', 8, 22 * s, 1, 4, 1.2)),
  ...bothZ((s) => box('cover', 20, 36 * s, 6, 4, 5)),
  ...bothZ((s) => box('cover', 44, 36 * s, 3, 2, 1.5)),
  ...bothZ((s) => box('cover', 6, 34 * s, 2, 2, 2)),

  // Jump pads in the side lanes that throw you onto the catwalk.
  ...bothZ((s) => pad(40, 24 * s, [0, 20, 6 * s], red)),
];

// ---------------------------------------------------------------------------
// Shared center and perimeter (authored once).
// ---------------------------------------------------------------------------
const shared = [
  box('floor', 0, 0, 124, 84, 1, -1),

  // End walls behind each spawn.
  box('wall', 61, 0, 2, 84, 14),
  box('wall', -61, 0, 2, 84, 14),
  // Long side walls: the full 120 m is a wall-run surface.
  box('wallrun', 0, 41, 120, 2, 14),
  box('wallrun', 0, -41, 120, 2, 14),

  // Center platform, 6 m high, open underneath.
  box('platform', 0, 0, 14, 14, 0.8, 5.2),
  ...[-5, 5].flatMap((x) => [-5, 5].map((z) => box('structure', x, z, 1.2, 1.2, 5.2))),
  box('cover', 0, 0, 3, 3, 1.5), // under the platform
  ramp([0, 0, 19], [0, 6, 7], 5),
  ramp([0, 0, -19], [0, 6, -7], 5),
];

export const arenaLayout = {
  name: 'Crossfire Yard',
  size: ARENA_SIZE,
  elements: [...shared, ...redHalf, ...redHalf.map(rotate)],
  spawns: {
    red: [
      { position: [54, 4, -6], yaw: Math.PI / 2 },
      { position: [54, 4, 6], yaw: Math.PI / 2 },
      { position: [57, 4, -3], yaw: Math.PI / 2 },
    ],
    blue: [
      { position: [-54, 4, 6], yaw: -Math.PI / 2 },
      { position: [-54, 4, -6], yaw: -Math.PI / 2 },
      { position: [-57, 4, 3], yaw: -Math.PI / 2 },
    ],
  },
};
