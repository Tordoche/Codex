import { clamp, moveTowards, sign, TAU } from '../core/math.js';
import { G, AIR_DENSITY } from './setup.js';

/**
 * Two-axle "bicycle" model with slip angles, load transfer, aero downforce and
 * a friction circle per axle.
 *
 * Frame convention: world +x right, +y down (canvas). heading 0 points along
 * +x; positive heading/yaw rotates clockwise on screen, so positive steer,
 * positive yaw rate and positive lateral velocity all mean "to the car's right".
 */

const CG_HEIGHT = 0.42;      // m, used for longitudinal load transfer
const SLIP_SHAPE = 1.7;      // Pacejka-ish shape factor

/** Normalised tyre curve: peaks at ~1 for a normalised slip of ~1. */
function tyreCurve(normalisedSlip) {
  return Math.sin(SLIP_SHAPE * Math.atan(1.35 * normalisedSlip)) / 0.978;
}

export class Vehicle {
  /**
   * @param {object} stats output of computeStats()
   * @param {object} opts  { livery, name, isPlayer }
   */
  constructor(stats, opts = {}) {
    this.stats = stats;
    this.livery = opts.livery || { body: '#e8443a', accent: '#fff', pattern: 'stripe', wheels: '#1b1d22' };
    this.name = opts.name || 'Piloto';
    this.isPlayer = !!opts.isPlayer;

    this.x = 0; this.y = 0; this.heading = 0;
    this.vx = 0; this.vy = 0; this.yawRate = 0;
    this.steer = 0;
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: false };

    // Telemetry the renderer / HUD / AI read.
    this.speed = 0;
    this.vLong = 0; this.vLat = 0;
    this.slipFront = 0; this.slipRear = 0;
    this.skid = 0;            // 0..1 how much the tyres are sliding
    this.accelLong = 0;
    this.onTrack = true;
    this.surfaceGrip = 1;
    this.tyreWear = 0;        // 0..1, 1 = fully worn
    this.collisionFlash = 0;

    // Previous transform, for render interpolation.
    this.prev = { x: 0, y: 0, heading: 0 };
  }

  setStats(stats) {
    this.stats = stats;
  }

  placeAt(x, y, heading, speed = 0) {
    this.x = x; this.y = y; this.heading = heading;
    this.vx = Math.cos(heading) * speed;
    this.vy = Math.sin(heading) * speed;
    this.yawRate = 0;
    this.steer = 0;
    // Keep telemetry consistent immediately: callers read `speed` before the
    // first step (respawns, camera snap, "is the car stopped?" checks).
    this.speed = speed;
    this.vLong = speed;
    this.vLat = 0;
    this.slipFront = this.slipRear = 0;
    this.skid = 0;
    this.accelLong = 0;
    this.prev = { x, y, heading };
  }

  get forward() {
    return { x: Math.cos(this.heading), y: Math.sin(this.heading) };
  }

  /**
   * @param {number} dt fixed timestep
   * @param {{grip:number, drag:number, onTrack:boolean}} surface
   */
  step(dt, surface) {
    const st = this.stats;
    this.prev.x = this.x;
    this.prev.y = this.y;
    this.prev.heading = this.heading;

    const inp = this.input;
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);

    // Body-frame velocity.
    let vLong = this.vx * cosH + this.vy * sinH;
    let vLat = -this.vx * sinH + this.vy * cosH;
    const speed = Math.hypot(vLong, vLat);

    // --- steering -----------------------------------------------------------
    // Less lock at speed, otherwise the car is undriveable on the straights.
    const speedFactor = 1 / (1 + speed * speed / 1400);
    const targetSteer = clamp(inp.steer, -1, 1) * st.steerMax * (0.35 + 0.65 * speedFactor);
    this.steer = moveTowards(this.steer, targetSteer, st.steerSpeed * dt * (0.6 + 0.4 * speedFactor));
    const delta = this.steer;

    // --- vertical loads -----------------------------------------------------
    const downforce = 0.5 * AIR_DENSITY * st.downforceArea * speed * speed;
    const totalLoad = st.mass * G + downforce;
    const transfer = clamp(st.mass * this.accelLong * CG_HEIGHT / st.wheelbase,
      -totalLoad * 0.35, totalLoad * 0.35);
    const loadFront = Math.max(totalLoad * st.frontWeight - transfer, totalLoad * 0.12);
    const loadRear = Math.max(totalLoad * (1 - st.frontWeight) + transfer, totalLoad * 0.12);

    const wear = 1 - 0.16 * this.tyreWear;
    const gripF = st.gripFront * surface.grip * wear;
    const gripR = st.gripRear * surface.grip * wear * (inp.handbrake ? 0.45 : 1);

    // --- slip angles --------------------------------------------------------
    // Below walking pace the atan2 blows up, so blend into kinematic steering.
    const kinematicBlend = clamp((speed - 0.8) / 2.5, 0, 1);
    const vAbs = Math.max(Math.abs(vLong), 0.8);
    const dir = sign(vLong) || 1;
    let slipF = Math.atan2(vLat + this.yawRate * st.a, vAbs) - delta * dir;
    let slipR = Math.atan2(vLat - this.yawRate * st.b, vAbs);
    slipF *= kinematicBlend;
    slipR *= kinematicBlend;
    this.slipFront = slipF;
    this.slipRear = slipR;

    // --- lateral forces (saturating tyre curve) -----------------------------
    let fyFront = -gripF * loadFront * tyreCurve(st.cornerFront * slipF / Math.max(gripF, 0.2));
    let fyRear = -gripR * loadRear * tyreCurve(st.cornerRear * slipR / Math.max(gripR, 0.2));

    // --- longitudinal forces ------------------------------------------------
    // Power-limited tractive force with a soft rev limiter near top speed.
    const limiter = clamp(1 - (speed - st.topSpeed * 0.94) / (st.topSpeed * 0.12), 0, 1);
    const tractive = Math.min(st.maxTractiveForce, st.power / Math.max(speed, 6.5) * st.accelFactor)
      * inp.throttle * limiter;

    let braking = inp.brake * st.brakeForce;
    // Pressing "brake" while stopped or already reversing means reverse gear.
    let reverse = 0;
    if (inp.brake > 0 && vLong < 0.6) {
      braking = 0;
      reverse = -inp.brake * st.maxTractiveForce * 0.42;
    }
    const handbrakeForce = inp.handbrake ? st.brakeForce * 0.55 : 0;

    const brakeFront = (braking * st.brakeBias);
    const brakeRear = braking * (1 - st.brakeBias) + handbrakeForce;

    let fxFront = -brakeFront * dir;
    let fxRear = -brakeRear * dir + reverse;
    if (st.drive === 'fwd') fxFront += tractive;
    else if (st.drive === 'rwd') fxRear += tractive;
    else { fxFront += tractive * 0.45; fxRear += tractive * 0.55; }

    // --- friction circle ----------------------------------------------------
    const circle = (fx, fy, mu, load) => {
      const max = mu * load;
      const mag = Math.hypot(fx, fy);
      if (mag > max && mag > 1e-6) {
        const k = max / mag;
        return [fx * k, fy * k, true];
      }
      return [fx, fy, false];
    };
    let slidingF, slidingR;
    [fxFront, fyFront, slidingF] = circle(fxFront, fyFront, gripF, loadFront);
    [fxRear, fyRear, slidingR] = circle(fxRear, fyRear, gripR, loadRear);

    // --- resistances --------------------------------------------------------
    const drag = 0.5 * AIR_DENSITY * st.cdA * speed * speed;
    // Rolling resistance fades in over the first couple of m/s. A constant
    // force here can exceed the traction available on a low-grip surface, and
    // then a car stopped on grass can never pull away again.
    const rolling = (st.rollingResistance + surface.drag) * totalLoad * clamp(speed / 2, 0, 1);
    const resist = (drag + rolling) * (speed > 0.05 ? 1 : 0);

    const fxTotal = fxFront * Math.cos(delta) - fyFront * Math.sin(delta) + fxRear
      - resist * (vLong / Math.max(speed, 1e-3));
    const fyTotal = fxFront * Math.sin(delta) + fyFront * Math.cos(delta) + fyRear
      - resist * (vLat / Math.max(speed, 1e-3));
    const mz = st.a * (fyFront * Math.cos(delta) + fxFront * Math.sin(delta)) - st.b * fyRear;

    // --- integrate ----------------------------------------------------------
    const ax = fxTotal / st.mass + this.yawRate * vLat;
    const ay = fyTotal / st.mass - this.yawRate * vLong;
    this.accelLong = ax;

    vLong += ax * dt;
    vLat += ay * dt;

    // Kill jitter around standstill.
    if (Math.abs(vLong) < 0.06 && inp.throttle === 0 && inp.brake === 0) vLong = 0;
    if (Math.abs(vLat) < 0.04) vLat = 0;

    this.yawRate += (mz / st.inertia) * dt;
    // Yaw damping keeps low-speed spins from looking like a fidget spinner.
    this.yawRate *= 1 - clamp(2.4 * dt * (1 - kinematicBlend * 0.85), 0, 0.6);
    if (speed < 0.4) this.yawRate *= 0.86;

    this.heading += this.yawRate * dt;
    if (this.heading > Math.PI) this.heading -= TAU;
    else if (this.heading < -Math.PI) this.heading += TAU;

    const nCos = Math.cos(this.heading);
    const nSin = Math.sin(this.heading);
    this.vx = vLong * nCos - vLat * nSin;
    this.vy = vLong * nSin + vLat * nCos;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // --- telemetry ----------------------------------------------------------
    this.vLong = vLong;
    this.vLat = vLat;
    this.speed = Math.hypot(vLong, vLat);
    const slipMag = Math.max(Math.abs(slipF), Math.abs(slipR));
    this.skid = clamp((slidingF || slidingR ? 0.45 : 0) + slipMag * 2.2, 0, 1) * clamp(this.speed / 6, 0, 1);
    this.tyreWear = clamp(this.tyreWear + this.skid * st.tyreWear * 0.0016 * dt * this.speed, 0, 1);
    this.onTrack = surface.onTrack;
    this.surfaceGrip = surface.grip;
    if (this.collisionFlash > 0) this.collisionFlash = Math.max(0, this.collisionFlash - dt * 3);
  }

  /** Bounces the car off a wall whose outward normal is (nx, ny). */
  hitWall(nx, ny, penetration, restitution = 0.25) {
    this.x -= nx * penetration;
    this.y -= ny * penetration;
    const vn = this.vx * nx + this.vy * ny;
    if (vn > 0) {
      this.vx -= (1 + restitution) * vn * nx;
      this.vy -= (1 + restitution) * vn * ny;
      // Scrub off speed and unsettle the car, like scraping a barrier.
      this.vx *= 0.86; this.vy *= 0.86;
      this.yawRate *= 0.6;
      this.collisionFlash = Math.min(1, this.collisionFlash + Math.abs(vn) / 18);
    }
  }

  /** Interpolated transform for rendering between fixed steps. */
  renderTransform(alpha) {
    let dh = this.heading - this.prev.heading;
    if (dh > Math.PI) dh -= TAU;
    else if (dh < -Math.PI) dh += TAU;
    return {
      x: this.prev.x + (this.x - this.prev.x) * alpha,
      y: this.prev.y + (this.y - this.prev.y) * alpha,
      heading: this.prev.heading + dh * alpha,
    };
  }
}
