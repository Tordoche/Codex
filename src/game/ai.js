import { clamp, wrapAngle, makeRng } from '../core/math.js';
import { G, AIR_DENSITY } from './setup.js';

const NAMES = [
  'Nuria Vega', 'Beto Salas', 'Iker Roldán', 'Chus Marín', 'Lía Ferrán',
  'Dani Osuna', 'Kenji Arai', 'Mara Duarte', 'Tomás Iriarte', 'Sofi Belmonte',
  'Rai Cordero', 'Vera Lombardi',
];

export function aiName(i) {
  return NAMES[i % NAMES.length];
}

/**
 * Target speed at every point of the racing line.
 *
 * Start from the pure cornering limit (v = √(a_lat / κ)), then sweep backwards
 * around the loop applying the braking the tyres still have left after paying
 * for the corner — the friction ellipse. Without that second step the driver
 * plans a stop it cannot physically make while also turning, arrives too fast
 * and lands in the gravel.
 */
export function buildSpeedProfile(track, stats, skill = 0.8) {
  const n = track.racingLine.length;
  const ds = track.step;
  const grip = (stats.gripFront + stats.gripRear) / 2 * (0.8 + 0.2 * skill);
  const latLimit = grip * G;
  const brakeLimit = Math.min(stats.brakeForce / stats.mass, latLimit * 1.05);
  const margin = 0.86 + 0.08 * skill;   // nobody drives the theoretical limit

  // Downforce grows with v², so a winged car's cornering speed is the solution
  // of v²·κ = grip·(g + ρ·A·v²/2m), not simply √(a_lat/κ).
  const aeroGain = grip * AIR_DENSITY * stats.downforceArea / (2 * stats.mass);

  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.max(Math.abs(track.racingLine[i].curvature), 1e-4);
    const denom = k - aeroGain;
    const vmax = denom <= 1e-5 ? stats.topSpeed : Math.sqrt(latLimit / denom);
    v[i] = Math.min(stats.topSpeed, vmax);
  }

  // Backward pass, three times around so the loop's wrap converges.
  for (let pass = 0; pass < 3; pass++) {
    for (let k = n - 1; k >= 0; k--) {
      const i = k, j = (k + 1) % n;
      const used = clamp(v[i] * v[i] * Math.abs(track.racingLine[i].curvature) / latLimit, 0, 0.985);
      const along = brakeLimit * Math.sqrt(1 - used * used);
      const cap = Math.sqrt(v[j] * v[j] + 2 * along * ds);
      if (cap < v[i]) v[i] = cap;
    }
  }
  for (let i = 0; i < n; i++) v[i] *= margin;

  return {
    track, stats, latLimit, speeds: v,
    /** Target speed at arc length `s`, interpolated. */
    at(s) {
      const f = (((s % track.length) + track.length) % track.length) / ds;
      const i = Math.floor(f) % n;
      const t = f - Math.floor(f);
      return v[i] + (v[(i + 1) % n] - v[i]) * t;
    },
  };
}

/**
 * Racing-line follower: aims at a lookahead point on the precomputed line and
 * paces itself with the speed profile above, with a per-driver skill factor
 * that shifts how close to the limit it dares to run.
 */
export class AIDriver {
  /**
   * @param {number} skill 0..1
   * @param {number} seed
   */
  constructor(skill = 0.8, seed = 1) {
    this.skill = clamp(skill, 0.2, 1);
    this.rng = makeRng(seed);
    this.noise = 0;
    this.noiseTimer = 0;
    this.mistake = 0;
    this.lateralBias = (this.rng() - 0.5) * 1.5;
  }

  drive(dt, v, race) {
    const track = race.track;
    const st = v.stats;
    const q = track.query(v.x, v.y, this.lastS ?? null);
    this.lastS = q.s;

    // Wander a little so the pack doesn't drive like a single organism.
    this.noiseTimer -= dt;
    if (this.noiseTimer <= 0) {
      this.noiseTimer = 0.7 + this.rng() * 1.6;
      this.noise = (this.rng() - 0.5) * (1 - this.skill) * 1.4;
      if (this.rng() < 0.02 * (1 - this.skill)) this.mistake = 0.5 + this.rng();
    }
    if (this.mistake > 0) this.mistake = Math.max(0, this.mistake - dt);

    if (this._recover(dt, v, race, q)) return;

    // ---- where to aim ------------------------------------------------------
    // Short lookahead: a long one cuts corners and drifts wide on the exit.
    const lookahead = clamp(6 + v.speed * 0.5, 8, 26);
    const aim = track.lineAt(q.s + lookahead);
    const ahead = track.at(q.s + lookahead);
    const avoid = this._avoidance(v, race, q);
    const targetX = aim.x + ahead.nx * (avoid + this.lateralBias);
    const targetY = aim.y + ahead.ny * (avoid + this.lateralBias);

    const desired = Math.atan2(targetY - v.y, targetX - v.x);
    let err = wrapAngle(desired - v.heading);
    err -= v.slipRear * 0.55;                       // counter-steer when loose

    // Pure pursuit alone rings like a bell at low speed and drifts to the
    // inside of long corners. Yaw damping kills the ringing; the cross-track
    // term puts the car back on the line instead of parallel to it.
    const crossTrack = q.lateral - (track.lineAt(q.s).offset + avoid + this.lateralBias);
    let steer = clamp(
      err * 3.0 - v.yawRate * 0.35 - clamp(crossTrack * 0.05, -0.35, 0.35) + this.noise * 0.35,
      -1, 1,
    );

    // Past the front tyres' peak slip angle, more lock means *less* grip. Wind
    // the wheel back instead of ploughing straight on, like a real driver.
    const peakSlip = 1.15 * st.gripFront / st.cornerFront;
    if (Math.abs(v.slipFront) > peakSlip) {
      steer *= clamp(peakSlip / Math.abs(v.slipFront), 0.35, 1);
    }

    // ---- how fast can we go ------------------------------------------------
    const profile = this._profile(track, st);
    let targetSpeed = profile.at(q.s + 2 + v.speed * 0.1);
    if (this.mistake > 0) targetSpeed *= 0.62;
    if (!q.onTrack) targetSpeed = Math.min(targetSpeed, 18);

    const diff = targetSpeed - v.speed;
    let throttle = clamp(diff / 5, 0, 1);
    const brake = clamp(-diff / 5, 0, 1);

    // Combined slip: whatever the tyres already spend on cornering is not
    // available for acceleration.
    const latUsed = clamp(v.speed * v.speed * Math.abs(track.lineAt(q.s).curvature) / profile.latLimit, 0, 1);
    throttle *= clamp(1.15 - latUsed, 0, 1);
    if (Math.abs(v.slipRear) > 0.28) throttle *= 0.45;   // don't power out of a slide
    throttle *= clamp(1 - Math.abs(err) * 0.9, 0.15, 1); // nor while pointing the wrong way

    // Traction control: a muscle car on a hairpin exit has far more torque
    // than its driven axle can put down, and reacting to the slide is too late.
    const driven = st.drive === 'rwd' ? 1 - st.frontWeight
      : st.drive === 'fwd' ? st.frontWeight : 1;
    const gripForce = profile.latLimit * st.mass * driven * Math.sqrt(1 - latUsed * latUsed);
    const engineForce = Math.min(st.maxTractiveForce, st.power / Math.max(v.speed, 6.5) * st.accelFactor);
    if (engineForce > gripForce) throttle = Math.min(throttle, gripForce / engineForce);

    v.input.steer = steer;
    v.input.throttle = throttle;
    v.input.brake = brake;
    v.input.handbrake = false;
  }

  /** Builds (once per track + car) the speed profile this driver aims to hit. */
  _profile(track, stats) {
    if (this.profile && this.profile.track === track && this.profile.stats === stats) {
      return this.profile;
    }
    this.profile = buildSpeedProfile(track, stats, this.skill);
    return this.profile;
  }

  /**
   * Spun, beached on the grass or nose-first into a barrier: back up, point at
   * the track again, drive on. Returns true while it owns the controls.
   */
  _recover(dt, v, race, q) {
    if (!race.racing) { this.stuck = 0; this.reversing = 0; this.rejoining = 0; return false; }
    const track = race.track;

    // Phase 1 — back away from whatever we are wedged against.
    if (this.reversing > 0) {
      this.reversing -= dt;
      // Steering the "wrong" way while reversing swings the nose back on line.
      const wrongWay = v.forward.x * q.tx + v.forward.y * q.ty < 0;
      const toTrack = clamp(-q.lateral / 6, -1, 1) * (wrongWay ? -1 : 1);
      // Half lock at most: on full lock the front tyres scrub away the little
      // traction a low-grip surface offers.
      v.input.steer = clamp(-toTrack, -0.5, 0.5);
      v.input.throttle = 0;
      v.input.brake = 1;          // at a standstill the brake becomes reverse
      v.input.handbrake = false;
      if (this.reversing <= 0) { this.rejoining = 3.5; this.stuck = 0; }
      return true;
    }

    // Phase 2 — commit to driving back onto the track. Without this grace the
    // stuck timer re-arms mid-escape and the car reverses forever.
    if (this.rejoining > 0) {
      this.rejoining -= dt;
      const target = track.at(q.s + 22);
      const desired = Math.atan2(target.y - v.y, target.x - v.x);
      const err = wrapAngle(desired - v.heading);
      v.input.steer = clamp(err * 2.2 - v.yawRate * 0.3, -0.7, 0.7);
      v.input.throttle = Math.abs(err) > 1.2 ? 0 : 0.55;
      v.input.brake = 0;
      v.input.handbrake = false;
      if (q.onTrack && v.speed > 9) this.rejoining = 0;   // back in the race
      return true;
    }

    // "Crawling and going nowhere" counts as stuck too: a car scrabbling on
    // grass at 2 m/s with the wheel on full lock will never free itself.
    const crawling = v.speed < 1.5 || (!q.onTrack && v.speed < 4 && v.input.throttle > 0.5);
    this.stuck = crawling ? (this.stuck || 0) + dt : 0;

    // Spinning in circles moves the car without getting it anywhere, so also
    // watch the distance actually gained along the track.
    this.sinceCheck = (this.sinceCheck || 0) + dt;
    if (this.sinceCheck > 4) {
      const gained = Math.abs(track.deltaS(this.checkS ?? q.s, q.s));
      if (this.checkS !== undefined && gained < 12) this.stuck = 2;
      this.checkS = q.s;
      this.sinceCheck = 0;
    }

    if (this.stuck > 1.4) {
      this.reversing = 1.6;
      this.stuck = 0;
      this.checkS = undefined;
    }
    return false;
  }

  /** Lateral offset (metres) to dodge whoever is right in front. */
  _avoidance(v, race, q) {
    let offset = 0;
    for (const other of race.entrants) {
      const o = other.vehicle;
      if (o === v) continue;
      const dx = o.x - v.x, dy = o.y - v.y;
      const d = Math.hypot(dx, dy);
      if (d > 26 || d < 1e-3) continue;
      const fwd = v.forward;
      const along = (dx * fwd.x + dy * fwd.y);
      if (along < 1) continue;                    // only cars ahead
      const side = (dx * -fwd.y + dy * fwd.x);    // + = to our right
      if (Math.abs(side) > 4.5) continue;
      const urgency = (26 - d) / 26;
      offset += (side > 0 ? -1 : 1) * urgency * 5.5;
    }
    return clamp(offset, -q.width / 2 + 2, q.width / 2 - 2);
  }
}

/** Builds a grid of opponents around the player's pace. */
export function makeFieldSkills(count, difficulty) {
  const base = { easy: 0.62, normal: 0.76, hard: 0.88, pro: 0.97 }[difficulty] ?? 0.76;
  return Array.from({ length: count }, (_, i) => clamp(base + (i - count / 2) * 0.022, 0.3, 1));
}
