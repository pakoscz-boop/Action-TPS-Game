import * as THREE from 'three';

// Over-the-shoulder third-person camera.
//
// Rotation comes straight from mouse input (no smoothing, so aim stays
// precise). Only the follow position is smoothed slightly, and the camera is
// pulled in when a wall is between it and the player so it never clips.

export const CAMERA_CONFIG = {
  pivotHeight: 1.55, // orbit point above the feet (around the neck)
  distance: 3.6, // meters behind the pivot
  shoulder: 0.65, // sideways offset to the right, keeps the crosshair clear of the body
  rise: 0.25, // extra height of the camera above the pivot
  followSharpness: 30, // how fast the pivot catches up (1/s); higher = tighter
  wallPadding: 0.25, // keep this far from geometry when pulled in
  baseFov: 75,
  speedFov: 10, // extra FOV at full speed
  fovSpeedStart: 8, // m/s where the FOV starts widening
  fovSpeedFull: 20, // m/s where it reaches baseFov + speedFov
  orbitHeight: 1.0, // free-look orbit center above the feet (mid body)
  hideCharacterBelow: 0.9, // hide the character if the camera gets this close
  wallRunRoll: 0.09, // rad the view tilts away from the wall during a wall run (0 = off)
  rollSharpness: 7, // how fast the tilt eases in and out (1/s)
};

export class ThirdPersonCamera {
  constructor(camera, obstacles) {
    this.camera = camera;
    this.obstacles = obstacles;
    this.pivot = new THREE.Vector3();
    this.hasPivot = false;
    this.ray = new THREE.Raycaster();
    this.distance = CAMERA_CONFIG.distance;
    this.roll = 0;
  }

  snap() {
    this.hasPivot = false;
  }

  // Returns how far the camera ended up from the pivot.
  // wallNormal: set during a wall run, tilts the view away from the wall.
  update(dt, { position, yaw, pitch, speed, wallNormal = null }) {
    const c = CAMERA_CONFIG;
    const target = new THREE.Vector3(position.x, position.y + c.pivotHeight, position.z);
    if (!this.hasPivot) {
      this.pivot.copy(target);
      this.hasPivot = true;
    } else {
      this.pivot.lerp(target, 1 - Math.exp(-c.followSharpness * dt));
    }

    const rot = new THREE.Euler(pitch, yaw, 0, 'YXZ');
    const back = new THREE.Vector3(0, 0, 1).applyEuler(rot);
    const right = new THREE.Vector3(1, 0, 0).applyEuler(rot);
    const up = new THREE.Vector3(0, 1, 0).applyEuler(rot);

    // Shoulder point first, then pull back from it.
    const shoulder = this.pivot.clone().addScaledVector(right, c.shoulder).addScaledVector(up, c.rise);
    const shoulderDist = this.clearance(this.pivot, shoulder);
    const origin = this.pivot.clone().lerp(shoulder, shoulderDist);

    const want = c.distance;
    this.ray.set(origin, back);
    this.ray.far = want + c.wallPadding;
    const hit = this.ray.intersectObjects(this.obstacles, false)[0];
    const allowed = hit ? Math.max(0.2, hit.distance - c.wallPadding) : want;
    // Pull in instantly so walls never get between; ease back out.
    this.distance = allowed < this.distance ? allowed : this.distance + (allowed - this.distance) * Math.min(1, 6 * dt);

    this.camera.position.copy(origin).addScaledVector(back, this.distance);
    // Wall on the view's right (its normal points left): roll left, and vice versa.
    const side = wallNormal ? -(wallNormal.x * Math.cos(yaw) - wallNormal.z * Math.sin(yaw)) : 0;
    this.roll += (side * c.wallRunRoll - this.roll) * (1 - Math.exp(-c.rollSharpness * dt));
    this.camera.rotation.set(pitch, yaw, this.roll, 'YXZ');

    const t = THREE.MathUtils.clamp((speed - c.fovSpeedStart) / (c.fovSpeedFull - c.fovSpeedStart), 0, 1);
    const fov = c.baseFov + c.speedFov * t;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, 8 * dt);
      this.camera.updateProjectionMatrix();
    }
    return this.camera.position.distanceTo(this.pivot);
  }

  // Free-look orbit: centered on the body (no shoulder offset), aimed at the
  // chest, at any yaw/pitch/distance, still pulled in by walls. Returns the
  // camera's distance from the orbit center.
  orbit(dt, { position, yaw, pitch, distance }) {
    const c = CAMERA_CONFIG;
    const target = new THREE.Vector3(position.x, position.y + c.orbitHeight, position.z);
    if (!this.hasPivot) {
      this.pivot.copy(target);
      this.hasPivot = true;
    } else {
      this.pivot.lerp(target, 1 - Math.exp(-c.followSharpness * dt));
    }
    const rot = new THREE.Euler(pitch, yaw, 0, 'YXZ');
    const back = new THREE.Vector3(0, 0, 1).applyEuler(rot);
    this.ray.set(this.pivot, back);
    this.ray.far = distance + c.wallPadding;
    const hit = this.ray.intersectObjects(this.obstacles, false)[0];
    const allowed = hit ? Math.max(0.3, hit.distance - c.wallPadding) : distance;
    this.distance = allowed < this.distance ? allowed : this.distance + (allowed - this.distance) * Math.min(1, 10 * dt);
    this.camera.position.copy(this.pivot).addScaledVector(back, this.distance);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    if (Math.abs(this.camera.fov - c.baseFov) > 0.01) {
      this.camera.fov += (c.baseFov - this.camera.fov) * Math.min(1, 8 * dt);
      this.camera.updateProjectionMatrix();
    }
    return this.distance;
  }

  // Fraction (0..1) of the way from a to b that is free of geometry.
  clearance(a, b) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    this.ray.set(a, dir.normalize());
    this.ray.far = len + CAMERA_CONFIG.wallPadding;
    const hit = this.ray.intersectObjects(this.obstacles, false)[0];
    if (!hit) return 1;
    return Math.max(0, (hit.distance - CAMERA_CONFIG.wallPadding) / len);
  }
}
