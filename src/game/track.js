import { catmullRom, clamp, distToSegment, TAU } from '../core/math.js';

export const SAMPLE_STEP = 3;        // metres between centreline samples
const GRID_CELL = 30;                // metres per spatial-hash cell
const HINT_WINDOW = 90;              // metres of track a hinted query may match
export const KERB_WIDTH = 1.4;       // metres of kerb outside the asphalt

/**
 * `drag` is an extra rolling-resistance coefficient. Off-track values are
 * deliberately harsh: cutting a corner has to cost more than it gains.
 */
export const SURFACES = {
  asphalt: { grip: 1.0, drag: 0 },
  kerb: { grip: 0.93, drag: 0.01 },
  grass: { grip: 0.45, drag: 0.18 },
  gravel: { grip: 0.38, drag: 0.28 },
};

/**
 * A track definition is just:
 *   { id, name, author, laps, closed, wallMargin, runoff, points: [[x, y, width], ...] }
 * Everything else (edges, checkpoints, racing line) is derived here.
 */
export class Track {
  /**
   * @param {object} def track definition
   * @param {{skipRacingLine?:boolean}} [opts] the editor rebuilds on every drag,
   *        where the racing-line solve is the only expensive part.
   */
  constructor(def, opts = {}) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.author = def.author || 'Oficial';
    this.laps = def.laps || 3;
    this.closed = def.closed !== false;
    this.runoff = def.runoff ?? 'grass';
    this.wallMargin = def.wallMargin ?? 9;

    this.samples = [];
    this.length = 0;
    this.left = [];
    this.right = [];
    this.grid = new Map();
    this.checkpoints = [];
    this.racingLine = [];
    this.bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

    this._resample();
    this._buildEdges();
    this._buildGrid();
    this._buildCheckpoints();
    if (opts.skipRacingLine) {
      this.racingLine = this.samples.map((s) => ({ x: s.x, y: s.y, offset: 0, s: s.s, curvature: s.curvature }));
    } else {
      this._buildRacingLine();
    }
    this._buildBounds();
  }

  // ---------------------------------------------------------------- geometry

  _resample() {
    const pts = this.def.points;
    if (pts.length < 3) throw new Error('Un circuito necesita al menos 3 puntos');
    const n = pts.length;
    const at = (i) => pts[((i % n) + n) % n];
    const raw = [];

    for (let i = 0; i < n; i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      // Subdivide each span enough that resampling by arc length is accurate.
      const approx = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(8, Math.ceil(approx / 1.5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        raw.push({
          x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
          y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
          width: catmullRom(p0[2] ?? 12, p1[2] ?? 12, p2[2] ?? 12, p3[2] ?? 12, t),
        });
      }
    }

    // Re-space at a constant arc length so `s` is metres everywhere.
    const cum = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    const total = cum[raw.length];
    const count = Math.max(16, Math.round(total / SAMPLE_STEP));
    const step = total / count;

    const samples = [];
    let seg = 0;
    for (let i = 0; i < count; i++) {
      const target = i * step;
      while (seg < raw.length - 1 && cum[seg + 1] < target) seg++;
      const t = (target - cum[seg]) / Math.max(cum[seg + 1] - cum[seg], 1e-6);
      const a = raw[seg], b = raw[(seg + 1) % raw.length];
      samples.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        width: a.width + (b.width - a.width) * t,
        s: target,
        tx: 0, ty: 0, nx: 0, ny: 0, curvature: 0,
      });
    }

    // Tangents (central difference), normals point to the driver's right.
    for (let i = 0; i < count; i++) {
      const p = samples[(i - 1 + count) % count];
      const q = samples[(i + 1) % count];
      const dx = q.x - p.x, dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const sm = samples[i];
      sm.tx = dx / len; sm.ty = dy / len;
      sm.nx = -sm.ty; sm.ny = sm.tx;
    }
    // Curvature from the heading change per metre.
    for (let i = 0; i < count; i++) {
      const p = samples[(i - 1 + count) % count];
      const q = samples[(i + 1) % count];
      let dth = Math.atan2(q.ty, q.tx) - Math.atan2(p.ty, p.tx);
      if (dth > Math.PI) dth -= TAU; else if (dth < -Math.PI) dth += TAU;
      samples[i].curvature = dth / (2 * step);
    }

    this.samples = samples;
    this.length = total;
    this.step = step;
  }

  _buildEdges() {
    this.left = this.samples.map((s) => ({ x: s.x - s.nx * s.width / 2, y: s.y - s.ny * s.width / 2 }));
    this.right = this.samples.map((s) => ({ x: s.x + s.nx * s.width / 2, y: s.y + s.ny * s.width / 2 }));
  }

  _buildGrid() {
    const key = (cx, cy) => `${cx},${cy}`;
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      const cx = Math.floor(s.x / GRID_CELL);
      const cy = Math.floor(s.y / GRID_CELL);
      // Register in a 3x3 block so a lookup only needs to touch one cell.
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const k = key(cx + ox, cy + oy);
          let bucket = this.grid.get(k);
          if (!bucket) this.grid.set(k, (bucket = []));
          bucket.push(i);
        }
      }
    }
  }

  _buildCheckpoints() {
    const n = clamp(Math.round(this.length / 110), 6, 24);
    this.checkpoints = [];
    for (let i = 0; i < n; i++) this.checkpoints.push((i * this.length) / n);
  }

  /**
   * Cheap racing line: repeatedly pull each point towards the midpoint of its
   * neighbours, then clamp back inside the asphalt. Converges to something very
   * close to the geometric ideal line, and it costs nothing at runtime.
   */
  _buildRacingLine() {
    const n = this.samples.length;
    const offset = new Float32Array(n);
    const margin = 2.4;   // keep the whole car on the asphalt, not just the line
    for (let iter = 0; iter < 260; iter++) {
      for (let i = 0; i < n; i++) {
        const s = this.samples[i];
        const prev = this.samples[(i - 1 + n) % n];
        const next = this.samples[(i + 1) % n];
        const po = offset[(i - 1 + n) % n];
        const no = offset[(i + 1) % n];
        const mx = (prev.x + prev.nx * po + next.x + next.nx * no) / 2;
        const my = (prev.y + prev.ny * po + next.y + next.ny * no) / 2;
        // Project the midpoint onto this sample's normal.
        const target = (mx - s.x) * s.nx + (my - s.y) * s.ny;
        const limit = Math.max(0, s.width / 2 - margin);
        offset[i] = clamp(offset[i] + (target - offset[i]) * 0.35, -limit, limit);
      }
    }

    this.racingLine = this.samples.map((s, i) => ({
      x: s.x + s.nx * offset[i],
      y: s.y + s.ny * offset[i],
      offset: offset[i],
      s: s.s,
      curvature: 0,
    }));

    // Curvature over a ±2-sample baseline: a 3-point estimate on an unevenly
    // spaced line produces spikes, and a spike makes the AI brake for a corner
    // that isn't there.
    const raw = new Float64Array(n);
    const K = 2;
    for (let i = 0; i < n; i++) {
      const p = this.racingLine[(i - K + n) % n];
      const c = this.racingLine[i];
      const q = this.racingLine[(i + K) % n];
      const a1 = Math.atan2(c.y - p.y, c.x - p.x);
      const a2 = Math.atan2(q.y - c.y, q.x - c.x);
      let d = a2 - a1;
      if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
      const len = (Math.hypot(c.x - p.x, c.y - p.y) + Math.hypot(q.x - c.x, q.y - c.y)) / 2 || 1;
      raw[i] = d / len;
    }
    for (let i = 0; i < n; i++) {
      this.racingLine[i].curvature =
        (raw[(i - 1 + n) % n] + 2 * raw[i] + raw[(i + 1) % n]) / 4;
    }
  }

  _buildBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of [...this.left, ...this.right]) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 20;
    this.bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  // ----------------------------------------------------------------- queries

  /**
   * Nearest point on the centreline.
   *
   * @param {number} x
   * @param {number} y
   * @param {number|null} hintS last known arc length for this car. On a track
   *   that runs back alongside itself, the geometrically nearest segment can
   *   belong to a completely different part of the lap; the hint keeps the
   *   answer on the stretch the car is actually driving.
   * @returns {{index:number, s:number, lateral:number, width:number, onTrack:boolean}}
   *          `lateral` is signed: positive = right of the driving direction.
   */
  query(x, y, hintS = null) {
    const cx = Math.floor(x / GRID_CELL);
    const cy = Math.floor(y / GRID_CELL);
    let candidates = this.grid.get(`${cx},${cy}`);
    // Far off the map: fall back to a full scan so we still return something.
    if (!candidates || candidates.length === 0) candidates = null;

    const n = this.samples.length;
    let best = -1, bestD2 = Infinity, bestT = 0;
    const test = (i) => {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % n];
      const r = distToSegment(x, y, a.x, a.y, b.x, b.y);
      if (r.d2 < bestD2) { bestD2 = r.d2; best = i; bestT = r.t; }
    };
    const near = (i) => Math.abs(this.deltaS(this.samples[i].s, hintS)) <= HINT_WINDOW;

    if (hintS !== null) {
      if (candidates) { for (const i of candidates) if (near(i)) test(i); }
      else for (let i = 0; i < n; i++) if (near(i)) test(i);
    }
    if (best < 0) {
      if (candidates) for (const i of candidates) test(i);
      else for (let i = 0; i < n; i++) test(i);
    }

    const a = this.samples[best];
    const b = this.samples[(best + 1) % n];
    const px = a.x + (b.x - a.x) * bestT;
    const py = a.y + (b.y - a.y) * bestT;
    const nx = a.nx + (b.nx - a.nx) * bestT;
    const ny = a.ny + (b.ny - a.ny) * bestT;
    const nlen = Math.hypot(nx, ny) || 1;
    const lateral = ((x - px) * nx + (y - py) * ny) / nlen;
    const width = a.width + (b.width - a.width) * bestT;
    // Samples are evenly spaced, so arc length is just index * step.
    const s = ((a.s + this.step * bestT) % this.length + this.length) % this.length;

    return {
      index: best, t: bestT, s, lateral, width,
      x: px, y: py, nx: nx / nlen, ny: ny / nlen,
      tx: a.tx, ty: a.ty,
      onTrack: Math.abs(lateral) <= width / 2,
    };
  }

  /** Surface properties at a query result. */
  surfaceAt(q) {
    const half = q.width / 2;
    const d = Math.abs(q.lateral);
    if (d <= half) return SURFACES.asphalt;
    if (d <= half + KERB_WIDTH) return SURFACES.kerb;
    return SURFACES[this.runoff] || SURFACES.grass;
  }

  /** Interpolated centreline sample at arc length `s`. */
  at(s) {
    const n = this.samples.length;
    const f = (((s % this.length) + this.length) % this.length) / this.step;
    const i = Math.floor(f) % n;
    const t = f - Math.floor(f);
    const a = this.samples[i], b = this.samples[(i + 1) % n];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      tx: a.tx + (b.tx - a.tx) * t,
      ty: a.ty + (b.ty - a.ty) * t,
      nx: a.nx + (b.nx - a.nx) * t,
      ny: a.ny + (b.ny - a.ny) * t,
      width: a.width + (b.width - a.width) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
      index: i,
    };
  }

  /** Racing-line point at arc length `s`. */
  lineAt(s) {
    const n = this.racingLine.length;
    const f = (((s % this.length) + this.length) % this.length) / this.step;
    const i = Math.floor(f) % n;
    const t = f - Math.floor(f);
    const a = this.racingLine[i], b = this.racingLine[(i + 1) % n];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
      // Signed distance of the line from the centreline: compare it with a
      // car's `lateral` to get the cross-track error straight away.
      offset: a.offset + (b.offset - a.offset) * t,
    };
  }

  /** Signed shortest distance from `from` to `to` around the loop. */
  deltaS(from, to) {
    let d = to - from;
    while (d > this.length / 2) d -= this.length;
    while (d < -this.length / 2) d += this.length;
    return d;
  }

  /** Grid slots behind the start line, two per row. */
  startGrid(count) {
    const slots = [];
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const s = ((-8 - row * 8) % this.length + this.length) % this.length;
      const p = this.at(s);
      const off = side * Math.min(p.width / 4, 3.2);
      slots.push({
        x: p.x + p.nx * off,
        y: p.y + p.ny * off,
        heading: Math.atan2(p.ty, p.tx),
      });
    }
    return slots;
  }
}

/** Total driving distance of a race, for UI estimates. */
export const raceDistance = (track) => track.length * track.laps;
