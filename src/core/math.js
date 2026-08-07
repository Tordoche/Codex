export const TAU = Math.PI * 2;

export const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => t * t * (3 - 2 * t);
export const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Moves `a` towards `b` by at most `maxDelta`. */
export function moveTowards(a, b, maxDelta) {
  const d = b - a;
  return Math.abs(d) <= maxDelta ? b : a + sign(d) * maxDelta;
}

/** Frame-rate independent exponential smoothing. */
export function damp(a, b, halfLife, dt) {
  if (halfLife <= 0) return b;
  return lerp(a, b, 1 - Math.pow(2, -dt / halfLife));
}

/** Centripetal-ish Catmull-Rom interpolation of four scalars. */
export function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export const dist2 = (ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  return dx * dx + dy * dy;
};

/**
 * Squared distance from point p to segment ab, plus the normalised
 * projection `t` of p onto the segment.
 */
export function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const len2 = abx * abx + aby * aby;
  let t = len2 === 0 ? 0 : ((px - ax) * abx + (py - ay) * aby) / len2;
  t = clamp(t, 0, 1);
  const cx = ax + abx * t, cy = ay + aby * t;
  return { d2: dist2(px, py, cx, cy), t, cx, cy };
}

/** Deterministic PRNG (mulberry32) — same seed, same race. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 12.345 -> "0:12.345" */
export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** +1.234 / -0.567 for delta times. */
export function formatDelta(seconds) {
  if (!isFinite(seconds)) return '';
  const s = seconds >= 0 ? '+' : '-';
  return `${s}${Math.abs(seconds).toFixed(3)}`;
}
