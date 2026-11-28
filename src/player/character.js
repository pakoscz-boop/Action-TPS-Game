import * as THREE from 'three';
import { TEAM_COLORS } from '../map/buildArena.js';

// Player character: a light-armored arena runner built from primitives.
// Proportions are for a 1.8 m tall player whose feet sit at the group origin
// and who faces -Z in local space (the same way the camera looks at yaw 0).
//
// Animation here is purely visual. It reads the player's state (velocity,
// grounded) and never moves the player.

export const CHARACTER_CONFIG = {
  height: 1.8,
  strideLength: 1.6, // meters per full leg cycle at a run
  turnSpeed: 18, // how fast the body turns to face the aim direction (1/s)
  maxLean: 0.22, // radians of forward lean at sprint speed
};

function part(geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// A limb that hangs from a pivot (shoulder or hip), so rotating the pivot swings it.
function limb(upperLen, lowerLen, radius, mats) {
  const root = new THREE.Group();
  const upper = part(new THREE.CapsuleGeometry(radius, upperLen - radius * 2, 4, 10), mats.suit, 0, -upperLen / 2, 0);
  root.add(upper);
  const joint = new THREE.Group();
  joint.position.y = -upperLen;
  root.add(joint);
  const lower = part(new THREE.CapsuleGeometry(radius * 0.9, lowerLen - radius * 2, 4, 10), mats.armor, 0, -lowerLen / 2, 0);
  joint.add(lower);
  return { root, joint, lower };
}

export function createCharacter(team = 'blue') {
  const teamColor = TEAM_COLORS[team];
  const mats = {
    suit: new THREE.MeshStandardMaterial({ color: '#373e4c', roughness: 0.8 }),
    armor: new THREE.MeshStandardMaterial({ color: '#e9ecf1', roughness: 0.45, metalness: 0.1 }),
    team: new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.5 }),
    visor: new THREE.MeshStandardMaterial({ color: '#0b0f16', emissive: teamColor, emissiveIntensity: 1.6, roughness: 0.2 }),
    glow: new THREE.MeshStandardMaterial({ color: '#0b0f16', emissive: '#22e3ff', emissiveIntensity: 2 }),
  };

  const root = new THREE.Group(); // at the feet, rotated to face aim
  const body = new THREE.Group(); // bobs and leans
  root.add(body);

  // Hips and torso.
  const hipY = 0.92;
  const pelvis = part(new THREE.BoxGeometry(0.36, 0.18, 0.22), mats.suit, 0, hipY, 0);
  body.add(pelvis);
  const torso = new THREE.Group();
  torso.position.y = hipY + 0.08;
  body.add(torso);
  torso.add(part(new THREE.CapsuleGeometry(0.17, 0.3, 4, 12), mats.suit, 0, 0.27, 0));
  const chest = part(new THREE.BoxGeometry(0.42, 0.3, 0.26), mats.armor, 0, 0.4, -0.01);
  torso.add(chest);
  torso.add(part(new THREE.BoxGeometry(0.43, 0.05, 0.27), mats.team, 0, 0.29, -0.01)); // team stripe
  torso.add(part(new THREE.BoxGeometry(0.3, 0.34, 0.12), mats.armor, 0, 0.38, 0.18)); // back unit
  for (const x of [-0.08, 0.08]) torso.add(part(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 8), mats.glow, x, 0.36, 0.25));

  // Head and helmet.
  const head = new THREE.Group();
  head.position.y = 0.66;
  torso.add(head);
  head.add(part(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 10), mats.suit, 0, 0.02, 0));
  head.add(part(new THREE.SphereGeometry(0.135, 20, 16), mats.armor, 0, 0.16, 0));
  const visor = part(new THREE.BoxGeometry(0.22, 0.07, 0.08), mats.visor, 0, 0.17, -0.1);
  head.add(visor);
  head.add(part(new THREE.BoxGeometry(0.04, 0.06, 0.2), mats.team, 0, 0.29, 0.01)); // crest

  // Arms (pivot at shoulders).
  const arms = [-1, 1].map((side) => {
    const a = limb(0.3, 0.3, 0.055, mats);
    a.root.position.set(0.27 * side, 0.52, 0);
    torso.add(a.root);
    a.root.add(part(new THREE.SphereGeometry(0.09, 12, 10), mats.team, 0, 0, 0)); // shoulder pad
    a.lower.add(part(new THREE.BoxGeometry(0.08, 0.08, 0.09), mats.suit, 0, -0.17, 0)); // hand
    return a;
  });

  // Legs (pivot at hips).
  const legs = [-1, 1].map((side) => {
    const l = limb(0.44, 0.44, 0.075, mats);
    l.root.position.set(0.11 * side, hipY, 0);
    body.add(l.root);
    l.lower.add(part(new THREE.BoxGeometry(0.12, 0.08, 0.24), mats.suit, 0, -0.22, -0.04)); // boot
    l.lower.add(part(new THREE.BoxGeometry(0.03, 0.03, 0.18), mats.glow, 0.065 * side, -0.2, -0.04)); // boot light
    return l;
  });

  // Placeholder rifle held in front, pointing forward.
  const gun = new THREE.Group();
  gun.position.set(0.12, 0.38, -0.3);
  torso.add(gun);
  gun.add(part(new THREE.BoxGeometry(0.08, 0.12, 0.55), mats.suit, 0, 0, 0));
  gun.add(part(new THREE.BoxGeometry(0.03, 0.03, 0.5), mats.glow, 0.045, 0.02, -0.02));
  gun.add(part(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8), mats.armor, 0, 0.02, -0.36).rotateX(Math.PI / 2));

  // Rest pose: both arms raised to hold the rifle.
  for (const [i, a] of arms.entries()) {
    a.root.rotation.x = 1.1;
    a.root.rotation.z = i === 0 ? 0.5 : -0.25;
    a.joint.rotation.x = 0.6;
  }

  let phase = 0;
  let facing = 0;

  return {
    object: root,
    // Sync visuals with the player state. `yaw` is where the player aims.
    update(dt, { position, velocity, grounded, yaw, sprintSpeed }) {
      root.position.copy(position);

      // Face the aim direction, smoothing only the visual turn.
      let diff = yaw - facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      facing += diff * Math.min(1, CHARACTER_CONFIG.turnSpeed * dt);
      root.rotation.y = facing;

      // Movement relative to facing: forward (+) / strafe (+right).
      const speed = Math.hypot(velocity.x, velocity.z);
      const fwd = -Math.sin(facing) * velocity.x - Math.cos(facing) * velocity.z;
      const right = Math.cos(facing) * velocity.x - Math.sin(facing) * velocity.z;
      const run = Math.min(1, speed / 6);

      if (grounded) {
        phase += (speed / CHARACTER_CONFIG.strideLength) * Math.PI * 2 * dt * Math.sign(fwd || 1);
        const swing = Math.sin(phase) * 0.9 * run;
        legs[0].root.rotation.x = swing;
        legs[1].root.rotation.x = -swing;
        legs[0].joint.rotation.x = -Math.max(0, -Math.cos(phase)) * 1.2 * run;
        legs[1].joint.rotation.x = -Math.max(0, Math.cos(phase)) * 1.2 * run;
        const strafe = THREE.MathUtils.clamp(right / 8, -1, 1) * 0.25;
        legs[0].root.rotation.z = strafe;
        legs[1].root.rotation.z = strafe;
        body.position.y = Math.abs(Math.sin(phase)) * 0.06 * run;
      } else {
        // Airborne: knees tucked, one leg forward.
        legs[0].root.rotation.x = 0.7;
        legs[0].joint.rotation.x = -1.1;
        legs[1].root.rotation.x = -0.2;
        legs[1].joint.rotation.x = -0.7;
        legs[0].root.rotation.z = legs[1].root.rotation.z = 0;
        body.position.y = 0.05;
      }

      // Lean into movement.
      const leanF = THREE.MathUtils.clamp(fwd / sprintSpeed, -1, 1) * CHARACTER_CONFIG.maxLean;
      const leanS = THREE.MathUtils.clamp(right / sprintSpeed, -1, 1) * CHARACTER_CONFIG.maxLean * 0.6;
      body.rotation.x += (-leanF - body.rotation.x) * Math.min(1, 10 * dt);
      body.rotation.z += (-leanS - body.rotation.z) * Math.min(1, 10 * dt);
    },
    // Tilt the upper body to follow vertical aim.
    aim(pitch) {
      torso.rotation.x = pitch * 0.5;
      head.rotation.x = pitch * 0.4;
    },
  };
}
