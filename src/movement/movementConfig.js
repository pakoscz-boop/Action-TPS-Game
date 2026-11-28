// Every movement tuning value lives here, so balancing happens in one file.
// Units: meters, seconds, m/s, m/s².

export const MOVEMENT_CONFIG = {
  body: {
    height: 1.8,
    radius: 0.4,
    stepHeight: 0.45, // ledges this high are stepped over
  },
  ground: {
    walkSpeed: 3.6, // while holding the walk key
    speed: 8,
    sprintSpeed: 13,
    accel: 14, // how fast speed approaches the target on the ground (1/s)
  },
  air: {
    accel: 2.5, // air steering strength; adds speed along your input only, never brakes
    gravity: 25,
    jumpSpeed: 9,
  },
  wall: {
    detectDistance: 0.25, // how close (beyond the body radius) a wall must be to count
    maxAngle: 55, // degrees between your input and the wall for vaults and mantles
    // Wall jump: press jump while airborne against a wall.
    jumpOut: 8, // away from the wall
    jumpUp: 8.5,
    jumpCarry: 0.5, // fraction of your input direction kept in the jump
    regrabDelay: 0.25, // seconds before the same wall can be used again
  },
  parkour: {
    // Vault: run into low, thin cover to hop over it without losing speed.
    vaultMaxHeight: 1.55, // top of the obstacle above your feet
    vaultMaxDepth: 1.6, // thicker obstacles are mantled onto instead
    vaultMinSpeed: 3, // m/s toward the obstacle needed to vault from the ground
    vaultClearance: 0.3, // how far above the top your feet clear it
    vaultMinForwardSpeed: 7, // forward speed kept (or given) through the vault
    // Mantle: pull up onto a ledge that is within reach while airborne,
    // or onto low, deep obstacles from the ground.
    mantleReach: 1.25, // ledge top this far above your feet can be grabbed
    mantleClearance: 0.35,
    mantleForwardSpeed: 3.5,
  },
  climb: {
    // Wall climbing is switched off: walls are not climbable.
    enabled: false,
    speed: 7.5,
    endSpeed: 3.5,
    duration: 1.1,
    slideSpeed: 2.5,
    sideSpeed: 2.5,
    minWallHeight: 1.2,
  },
};
