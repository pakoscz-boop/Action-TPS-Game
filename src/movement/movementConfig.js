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
  // Wall run (Mirror's Edge style): jump at a wall at an angle while
  // holding jump. If you are moving along the wall fast enough, you run on
  // it in a rising, then sinking arc for up to maxDuration. Release jump to
  // leap off; push away from the wall to drop. A press right at the wall is
  // still a wall kick; the run needs the button held before contact.
  wallRun: {
    enabled: true,
    detectDistance: 0.45, // how close (beyond the body radius) the wall must be
    minSpeed: 4.5, // m/s along the wall needed to start
    maxApproachAngle: 65, // degrees between your motion and the wall; more head-on is a kick, not a run
    minWallAbove: 1.2, // m the wall must rise above your feet
    maxFallSpeed: 7, // m/s: falling faster than this, you can't start
    startUpSpeed: 4.8, // m/s upward speed on contact (the step up the wall)
    gravityScale: 0.3, // share of gravity while running
    gravityRampTime: 0.35, // s at the end of the run over which gravity returns to full
    speed: 11, // m/s along the wall you settle toward
    speedAccel: 2.5, // 1/s how fast slower runs speed up toward speed
    speedDecay: 0.6, // 1/s how fast faster entries bleed toward speed
    maxDuration: 1.35, // s on the wall before you peel off
    wallGap: 0.04, // m kept between the body and the wall
    jumpUp: 7.5, // m/s upward when leaping off
    jumpOut: 6.5, // m/s straight away from the wall when leaping off
    jumpCarry: 0.95, // share of the run speed kept along the wall when leaping off
    dropPush: 1.5, // m/s away from the wall when dropping or running out of time
    pullAway: 0.6, // input pointing this much away from the wall drops you
    sameWallOncePerAir: true, // a wall (plane) can be run once until you land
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
  // Vault and mantle: press jump next to an obstacle or ledge in front of
  // you (on the ground or in the air). Thin, low obstacles are vaulted
  // (over and down the far side, keeping your speed); deep or tall ones are
  // mantled (pull up and step onto the top). Without the press you just
  // run into them.
  parkour: {
    detectDistance: 1.0, // how far in front (beyond the body radius) an obstacle can be when you press
    inputBuffer: 0.15, // s: a jump press this early still triggers once a ledge comes into range
    plantDistance: 0.35, // when running at it, the move starts this close (pressing earlier keeps you running until here)
    approachMinSpeed: 2, // m/s toward the obstacle for that run-up wait; slower presses start at once
    vaultMaxHeight: 1.55, // top of the obstacle above your feet
    vaultMaxDepth: 1.6, // thicker obstacles are mantled onto instead
    vaultClearance: -0.5, // root (standing-feet) height over the top at mid-vault; negative because the legs tuck up, so the real feet still clear it
    vaultLanding: 0.35, // extra distance past the far side where you land
    vaultCarry: 0.08, // s of run speed added to the landing distance (fast vaults fly further)
    vaultMaxDrop: 1.4, // if the ground beyond is lower, the vault ends airborne at this drop and you fall
    vaultMinForwardSpeed: 6, // forward speed through the vault (faster runs keep their speed)
    vaultTime: [0.3, 0.5], // s, min and max fast-vault duration (set by distance / speed)
    fastVaultSpeed: 5, // m/s into the obstacle at or above which you fast-vault; slower is a step-over
    slowVaultTime: 0.8, // s for a step-over vault
    slowVaultClearance: -0.1, // root height over the top for a step-over (a foot goes on the top)
    slowVaultExitSpeed: 3, // m/s after a step-over
    groundMantleMax: 2.5, // ledge height reachable with a mantle from standing
    mantleReach: 1.4, // ledge height above the feet you can grab while airborne
    mantleStepIn: 0.45, // how far onto the top you step
    mantleTime: [0.3, 0.12, 0.32, 0.7], // s: base + per meter of rise, clamped to [min, max]
    mantleRiseShare: 0.62, // share of the mantle spent rising (the rest steps onto the top)
    mantleForwardSpeed: 3.5, // m/s forward speed after a mantle
    mantleMomentum: 0.5, // share of the incoming speed into the ledge kept after a mantle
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
