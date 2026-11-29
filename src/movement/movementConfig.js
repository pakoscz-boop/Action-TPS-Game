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
    accel: 14, // how fast speed approaches the target while you hold a direction (1/s)
    decel: 11, // how fast you stop after releasing the keys (1/s)
    momentumDecay: 4.5, // how fast speed above the run target (after a dash or landing) bleeds off (1/s)
  },
  air: {
    accel: 2.5, // air steering strength; adds speed along your input only, never brakes
    gravity: 25,
    jumpSpeed: 9,
  },
  wall: {
    detectDistance: 0.25, // how close (beyond the body radius) a wall must be for vaults and mantles
    maxAngle: 55, // degrees between your input and the wall for vaults and mantles
  },
  // S4 League-style wall kick: press jump while airborne near any vertical
  // surface. The kick reflects your horizontal velocity off the wall, adds a
  // push away from it and a strong upward impulse, and keeps part of your
  // momentum, so the approach angle shapes the launch.
  wallJump: {
    detectDistance: 0.6, // how close (beyond the body radius) a surface must be to kick off it
    contactGrace: 0.08, // s: a wall you just drifted out of range of still counts (detection tolerance)
    minOverlap: 0.6, // m of the surface that must be beside the body (rules out floors, ceilings, curbs)
    verticalImpulse: 9.5, // m/s upward speed set by the kick
    launchStrength: 5.5, // m/s push straight away from the wall
    momentumRetention: 0.6, // share of the reflected incoming horizontal speed kept
    maxHorizontalSpeed: 17, // m/s cap on the launch, so chains stay controllable
    inputBuffer: 0.12, // s: a jump press this early still kicks once a wall comes into range
    anticipation: 0.035, // s pinned to the wall before the kick fires (the contact moment); 0 = instant
    cooldown: 0.12, // s between any two kicks (stops double triggers)
    sameWallDelay: 0.4, // s before the same surface can be kicked again; other walls are free (chains)
    airControl: 1.5, // air steering multiplier right after a kick (steering back into the wall is ignored)
    airControlTime: 0.4, // s that window lasts
  },
  // Dash: a short, fast burst in the input direction (or forward with no
  // input), on the ground or once in the air. Q, or double-tap a direction.
  dash: {
    speed: 19, // m/s during the burst
    duration: 0.17, // s
    exitSpeed: 11, // m/s kept in the dash direction afterward (momentum)
    cooldown: 0.45, // s from the start of one dash to the next
    airDashes: 1, // per airtime; landing or a wall kick restores them
    airLift: 1.2, // m/s upward set by an air dash (gravity is paused during the burst)
    doubleTapWindow: 0.24, // s between taps of the same direction key
    jumpCancel: true, // jumping mid-dash cancels it and keeps the speed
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
