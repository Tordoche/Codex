import { TAU } from '../core/math.js';

const RATE = 30;             // samples per second
const DT = 1 / RATE;

/**
 * Records the car's transform during each lap and keeps the fastest one, so
 * the player always races the best version of themselves.
 */
export class GhostRecorder {
  constructor() {
    this.current = [];
    this.acc = 0;
    this.best = null;        // { time, data:number[] }
  }

  reset() {
    this.current = [];
    this.acc = 0;
  }

  /** Call once per fixed step while racing. */
  sample(dt, v) {
    this.acc += dt;
    while (this.acc >= DT) {
      this.acc -= DT;
      this.current.push(
        Math.round(v.x * 20) / 20,
        Math.round(v.y * 20) / 20,
        Math.round(v.heading * 400) / 400,
      );
    }
  }

  /** Call when a lap is completed; keeps it if it's the fastest so far. */
  commitLap(lapTime) {
    const data = this.current;
    this.reset();
    if (data.length < 6) return false;
    if (!this.best || lapTime < this.best.time) {
      this.best = { time: lapTime, data };
      return true;
    }
    return false;
  }

  serialize() {
    return this.best ? { rate: RATE, time: this.best.time, data: this.best.data } : null;
  }
}

/** Plays back a recorded lap. */
export class GhostPlayer {
  constructor(record) {
    this.rate = record?.rate || RATE;
    this.data = record?.data || [];
    this.time = record?.time ?? Infinity;
    this.frames = Math.floor(this.data.length / 3);
    this.valid = this.frames > 1;
  }

  /** Transform at lap time `t` (seconds), or null once the lap has ended. */
  at(t) {
    if (!this.valid) return null;
    const f = t * this.rate;
    const i = Math.floor(f);
    if (i < 0) return this._frame(0);
    if (i >= this.frames - 1) return null;
    const a = this._frame(i);
    const b = this._frame(i + 1);
    const k = f - i;
    let dh = b.heading - a.heading;
    if (dh > Math.PI) dh -= TAU; else if (dh < -Math.PI) dh += TAU;
    return {
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      heading: a.heading + dh * k,
    };
  }

  _frame(i) {
    const o = i * 3;
    return { x: this.data[o], y: this.data[o + 1], heading: this.data[o + 2] };
  }

  /**
   * Precomputes distance-along-track per frame so we can answer "how long had
   * the ghost taken to get this far?" — that's the live delta on the HUD.
   */
  indexProgress(track) {
    if (!this.valid) return;
    this.progress = new Float64Array(this.frames);
    let prev = track.query(this.data[0], this.data[1]).s;
    let acc = 0;
    for (let i = 1; i < this.frames; i++) {
      const f = this._frame(i);
      const s = track.query(f.x, f.y).s;
      const d = track.deltaS(prev, s);
      if (Math.abs(d) < track.length * 0.25) acc += d;
      prev = s;
      this.progress[i] = acc;
    }
    this.totalDistance = acc;
  }

  /** Ghost's elapsed lap time after covering `d` metres, or null if unknown. */
  timeAtDistance(d) {
    if (!this.progress || d <= 0) return d <= 0 ? 0 : null;
    if (d >= this.totalDistance) return null;
    let lo = 0, hi = this.frames - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.progress[mid] < d) lo = mid + 1; else hi = mid;
    }
    const i = Math.max(1, lo);
    const p0 = this.progress[i - 1], p1 = this.progress[i];
    const k = p1 > p0 ? (d - p0) / (p1 - p0) : 0;
    return (i - 1 + k) / this.rate;
  }
}
