import { clamp } from '../core/math.js';

export const COUNTDOWN = 3.2;

/** Per-car race bookkeeping: laps, checkpoints, timing and position. */
class Entrant {
  constructor(vehicle, controller, index) {
    this.vehicle = vehicle;
    this.controller = controller;   // null for the human driver
    this.index = index;
    this.lap = 0;
    this.progress = 0;              // metres of valid track covered
    this.sPrev = 0;
    this.checkpointsHit = new Set();
    this.lapStart = 0;
    this.lapStartProgress = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.lastLap = 0;
    this.finished = false;
    this.finishTime = Infinity;
    this.position = index + 1;
    this.wrongWay = false;
    this.offTrackTime = 0;
  }
}

export class Race {
  /**
   * @param {import('./track.js').Track} track
   * @param {{vehicle:object, controller:object|null}[]} entries
   * @param {{laps?:number, mode?:string}} opts
   */
  constructor(track, entries, opts = {}) {
    this.track = track;
    this.laps = opts.laps || track.laps;
    this.mode = opts.mode || 'race';   // 'race' | 'timeattack' | 'test'
    this.entrants = entries.map((e, i) => new Entrant(e.vehicle, e.controller, i));
    this.playerEntrant = this.entrants.find((e) => e.vehicle.isPlayer) || this.entrants[0];
    this.time = 0;
    this.countdown = this.mode === 'test' ? 0 : COUNTDOWN;
    this.state = this.countdown > 0 ? 'countdown' : 'racing';
    this.events = [];                  // consumed by the HUD each frame

    const grid = track.startGrid(this.entrants.length);
    this.entrants.forEach((e, i) => {
      const slot = grid[i];
      e.vehicle.placeAt(slot.x, slot.y, slot.heading, 0);
      e.sPrev = track.query(slot.x, slot.y).s;
    });
  }

  emit(type, data) {
    this.events.push({ type, ...data });
  }

  drainEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  get racing() {
    return this.state === 'racing';
  }

  update(dt, playerInput) {
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before) this.emit('countdown', { value: Math.max(after, 0) });
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.entrants.forEach((e) => { e.lapStart = 0; e.lapStartProgress = e.progress; });
      }
    } else if (this.state === 'racing') {
      this.time += dt;
    }

    const frozen = this.state === 'countdown';

    for (const e of this.entrants) {
      const v = e.vehicle;
      if (e.controller && !frozen) e.controller.drive(dt, v, this);
      else if (v.isPlayer) {
        const inp = frozen ? { steer: 0, throttle: 0, brake: 0, handbrake: false } : playerInput;
        v.input.steer = inp.steer;
        v.input.throttle = inp.throttle;
        v.input.brake = inp.brake;
        v.input.handbrake = inp.handbrake;
      }
      if (frozen) {
        v.input.throttle = 0; v.input.brake = 0; v.input.steer = 0;
      }
      if (e.finished) {
        // Coast to a stop after the flag.
        v.input.throttle = 0;
        v.input.brake = 0.35;
      }

      const before = this.track.query(v.x, v.y, e.sPrev);
      const surface = this.track.surfaceAt(before);
      v.step(dt, { grip: surface.grip, drag: surface.drag, onTrack: before.onTrack });

      const after = this.track.query(v.x, v.y, e.sPrev);
      this._barriers(v, after);
      if (!frozen) this._progress(e, v, after);
      if (!after.onTrack && this.state === 'racing') e.offTrackTime += dt;
    }

    this._collisions();
    this._positions();

    if (this.state === 'racing' && this.entrants.every((e) => e.finished)) {
      this.state = 'finished';
      this.emit('raceover', {});
    }
    return this.state;
  }

  _barriers(v, q) {
    const limit = q.width / 2 + this.track.wallMargin;
    const over = Math.abs(q.lateral) - limit;
    if (over > 0) {
      const s = Math.sign(q.lateral);
      v.hitWall(q.nx * s, q.ny * s, over);
    }
  }

  _progress(e, v, q) {
    const track = this.track;
    const d = track.deltaS(e.sPrev, q.s);

    // Ignore teleport-sized jumps (respawn, wall clip through a hairpin).
    if (Math.abs(d) < track.length * 0.25) {
      e.progress += d;
      // Checkpoints strictly inside the arc we just covered.
      if (d > 0) {
        for (let i = 0; i < track.checkpoints.length; i++) {
          const cp = track.checkpoints[i];
          const a = track.deltaS(e.sPrev, cp);
          if (a >= 0 && a <= d) e.checkpointsHit.add(i);
        }
        // Lap counted when we cross s = 0 forward having hit every checkpoint.
        const crossed = track.deltaS(e.sPrev, 0) >= 0 && track.deltaS(e.sPrev, 0) <= d;
        if (crossed && e.checkpointsHit.size >= track.checkpoints.length && this.state === 'racing') {
          this._completeLap(e);
        }
      }
    }
    e.sPrev = q.s;

    const fwd = v.forward;
    const along = fwd.x * q.tx + fwd.y * q.ty;
    e.wrongWay = along < -0.2 && v.speed > 3;
  }

  _completeLap(e) {
    const lapTime = this.time - e.lapStart;
    e.lap++;
    e.checkpointsHit.clear();
    e.lapStart = this.time;
    e.lapStartProgress = e.progress;
    e.lastLap = lapTime;
    e.lapTimes.push(lapTime);
    if (lapTime < e.bestLap) {
      e.bestLap = lapTime;
      if (e.vehicle.isPlayer) this.emit('bestlap', { time: lapTime });
    }
    if (e.vehicle.isPlayer) this.emit('lap', { lap: e.lap, time: lapTime, total: this.laps });

    if (e.lap >= this.laps) {
      e.finished = true;
      e.finishTime = this.time;
      if (e.vehicle.isPlayer) this.emit('finish', { time: this.time, position: e.position });
    }
  }

  /** Circle-vs-circle push-apart with a bit of speed loss. */
  _collisions() {
    const list = this.entrants;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i].vehicle, b = list[j].vehicle;
        const ra = a.stats.length * 0.38, rb = b.stats.length * 0.38;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const min = ra + rb;
        if (d2 >= min * min || d2 < 1e-6) continue;

        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        const push = (min - d) / 2;
        const ma = a.stats.mass, mb = b.stats.mass;
        const total = ma + mb;
        a.x -= nx * push * (2 * mb / total);
        a.y -= ny * push * (2 * mb / total);
        b.x += nx * push * (2 * ma / total);
        b.y += ny * push * (2 * ma / total);

        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn > 0) continue;
        const impulse = -(1.35) * vn / (1 / ma + 1 / mb);
        a.vx -= impulse * nx / ma; a.vy -= impulse * ny / ma;
        b.vx += impulse * nx / mb; b.vy += impulse * ny / mb;
        a.collisionFlash = b.collisionFlash = Math.min(1, Math.abs(vn) / 14);
        a.yawRate *= 0.9; b.yawRate *= 0.9;
      }
    }
  }

  _positions() {
    const order = [...this.entrants].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      return b.progress - a.progress;
    });
    order.forEach((e, i) => { e.position = i + 1; });
    this.order = order;
  }

  /** Puts a stranded car back on the racing line facing the right way. */
  respawn(entrant) {
    const v = entrant.vehicle;
    const q = this.track.query(v.x, v.y);
    const p = this.track.at(q.s);
    v.placeAt(p.x, p.y, Math.atan2(p.ty, p.tx), Math.min(v.speed * 0.4, 12));
    entrant.sPrev = q.s;
    this.emit('respawn', {});
  }

  /** Fraction of the race completed by an entrant, 0..1. */
  fraction(e) {
    return clamp(e.progress / (this.track.length * this.laps), 0, 1);
  }

  results() {
    return [...(this.order || this.entrants)].map((e) => ({
      name: e.vehicle.name,
      isPlayer: e.vehicle.isPlayer,
      position: e.position,
      laps: e.lap,
      time: e.finishTime,
      bestLap: e.bestLap,
      livery: e.vehicle.livery,
    }));
  }
}
