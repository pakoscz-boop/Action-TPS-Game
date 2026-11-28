// Every movement tuning value lives here, so balancing happens in one file.
// Units: meters, seconds, m/s, m/s².

export const MOVEMENT_CONFIG = {
  body: {
    height: 1.8,
    radius: 0.4,
    stepHeight: 0.45, // ledges this high are stepped over
  },
  ground: {
    speed: 8,
    sprintSpeed: 13,
    accel: 14, // how fast speed approaches the target on the ground (1/s)
  },
  air: {
    accel: 2.5, // air steering strength; adds speed along your input only, never brakes
    gravity: 25,
    jumpSpeed: 9,
  },
  climb: {
    // Jump at a wall while holding forward to run up it.
    speed: 7.5, // upward speed at the start of a climb
    endSpeed: 3.5, // upward speed when the climb budget runs out
    duration: 1.1, // seconds of climbing per wall before you start sliding
    slideSpeed: 2.5, // max fall speed while hugging a wall with no climb left
    sideSpeed: 2.5, // sideways drift along the wall while climbing
    maxAngle: 55, // degrees between your input and the wall for a climb to start
    detectDistance: 0.25, // how close (beyond the body radius) a wall must be
    minWallHeight: 1.2, // walls lower than this above your feet are vaulted instead
    // Mantle: pop up onto the top when it comes within reach.
    mantleReach: 1.0, // wall top this far above the feet triggers the mantle
    mantleUpSpeed: 6.5,
    mantleForwardSpeed: 4,
    // Wall jump: press jump while on a wall.
    wallJumpOut: 8, // away from the wall
    wallJumpUp: 8.5,
    wallJumpCarry: 0.5, // fraction of your input direction kept in the jump
    regrabDelay: 0.25, // seconds before you can grab a wall again after a wall jump
  },
};
