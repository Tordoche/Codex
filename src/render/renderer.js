import { clamp, damp, wrapAngle, TAU } from '../core/math.js';
import { LIVERY_PATTERNS } from '../game/cars.js';

export const PPM = 10;   // pixels per metre at zoom 1

/** Chase camera: leads the car, zooms out with speed, optionally rotates. */
export class Camera {
  constructor() {
    this.x = 0; this.y = 0; this.zoom = 1; this.rotation = 0;
    this.rotates = true;
    this.shake = 0;
  }

  snapTo(v) {
    this.x = v.x; this.y = v.y;
    this.rotation = this.rotates ? -v.heading - Math.PI / 2 : 0;
    this.zoom = 1;
  }

  follow(v, dt) {
    const lead = clamp(v.speed * 0.3, 0, 11);
    const tx = v.x + Math.cos(v.heading) * lead;
    const ty = v.y + Math.sin(v.heading) * lead;
    this.x = damp(this.x, tx, 0.09, dt);
    this.y = damp(this.y, ty, 0.09, dt);

    const targetZoom = clamp(1.18 - v.speed / 190, 0.62, 1.18);
    this.zoom = damp(this.zoom, targetZoom, 0.25, dt);

    if (this.rotates) {
      const target = -v.heading - Math.PI / 2;
      this.rotation += wrapAngle(target - this.rotation) * (1 - Math.pow(2, -dt / 0.075));
    } else {
      this.rotation = damp(this.rotation, 0, 0.15, dt);
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}

/** Pre-builds Path2D geometry for a track so each frame is a handful of fills. */
export function buildTrackPaths(track) {
  const n = track.samples.length;

  // One quad per segment rather than a single ring polygon: it closes the loop
  // properly, copes with varying width, and still works if the trazado crosses
  // itself — which the editor happily lets players do.
  const asphalt = new Path2D();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    asphalt.moveTo(track.right[i].x, track.right[i].y);
    asphalt.lineTo(track.right[j].x, track.right[j].y);
    asphalt.lineTo(track.left[j].x, track.left[j].y);
    asphalt.lineTo(track.left[i].x, track.left[i].y);
    asphalt.closePath();
  }

  const edge = new Path2D();
  edge.moveTo(track.left[0].x, track.left[0].y);
  for (let i = 1; i < n; i++) edge.lineTo(track.left[i].x, track.left[i].y);
  edge.closePath();
  edge.moveTo(track.right[0].x, track.right[0].y);
  for (let i = 1; i < n; i++) edge.lineTo(track.right[i].x, track.right[i].y);
  edge.closePath();

  // Kerbs: alternating blocks wherever the corner is tight enough to cut.
  const kerbA = new Path2D();
  const kerbB = new Path2D();
  const KERB = 1.4;
  for (let i = 0; i < n; i++) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) < 0.006) continue;
    const inner = s.curvature > 0 ? 1 : -1;   // kerb on the inside of the turn
    const a = track.samples[i];
    const b = track.samples[(i + 1) % n];
    const path = (i >> 1) % 2 === 0 ? kerbA : kerbB;
    const x1 = a.x + a.nx * inner * a.width / 2;
    const y1 = a.y + a.ny * inner * a.width / 2;
    const x2 = b.x + b.nx * inner * b.width / 2;
    const y2 = b.y + b.ny * inner * b.width / 2;
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
    path.lineTo(x2 + b.nx * inner * KERB, y2 + b.ny * inner * KERB);
    path.lineTo(x1 + a.nx * inner * KERB, y1 + a.ny * inner * KERB);
    path.closePath();
  }

  // Start / finish: a checkered band across the track at s = 0.
  const start = track.at(0);
  const startLine = { p: start, path: new Path2D() };
  const squares = 10;
  const half = start.width / 2;
  for (let i = 0; i < squares; i++) {
    for (let row = 0; row < 2; row++) {
      if ((i + row) % 2) continue;
      const o1 = -half + (i * start.width) / squares;
      const o2 = -half + ((i + 1) * start.width) / squares;
      const l1 = row * 1.2, l2 = (row + 1) * 1.2;
      const pt = (o, l) => [
        start.x + start.nx * o + start.tx * l,
        start.y + start.ny * o + start.ty * l,
      ];
      const p1 = pt(o1, l1), p2 = pt(o2, l1), p3 = pt(o2, l2), p4 = pt(o1, l2);
      startLine.path.moveTo(p1[0], p1[1]);
      startLine.path.lineTo(p2[0], p2[1]);
      startLine.path.lineTo(p3[0], p3[1]);
      startLine.path.lineTo(p4[0], p4[1]);
      startLine.path.closePath();
    }
  }

  const racingLine = new Path2D();
  racingLine.moveTo(track.racingLine[0].x, track.racingLine[0].y);
  for (let i = 1; i < n; i++) racingLine.lineTo(track.racingLine[i].x, track.racingLine[i].y);
  racingLine.closePath();

  return { asphalt, edge, kerbA, kerbB, startLine, racingLine };
}

/** Fading tyre marks left where the tyres were sliding. */
class SkidTrail {
  constructor(max = 900) {
    this.max = max;
    this.items = [];
  }

  add(x, y, heading, strength, width) {
    const last = this.items[this.items.length - 1];
    if (last && (last.x - x) ** 2 + (last.y - y) ** 2 < 0.35) return;
    this.items.push({ x, y, heading, strength, width, life: 1 });
    if (this.items.length > this.max) this.items.splice(0, this.items.length - this.max);
  }

  update(dt) {
    for (const it of this.items) it.life -= dt * 0.055;
    while (this.items.length && this.items[0].life <= 0) this.items.shift();
  }

  clear() { this.items.length = 0; }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.paths = null;
    this.track = null;
    this.skids = new SkidTrail();
    this.showRacingLine = false;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  setTrack(track) {
    this.track = track;
    this.paths = buildTrackPaths(track);
    this.skids.clear();
  }

  /**
   * @param {{camera:Camera, cars:Array, ghost:object|null, dt:number}} scene
   */
  render(scene) {
    const { ctx } = this;
    const { camera, cars, ghost, dt } = scene;
    const track = this.track;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = scene.background || '#20361f';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!track) return;

    this.skids.update(dt);

    const scale = PPM * camera.zoom;
    const shakeX = camera.shake ? (Math.random() - 0.5) * camera.shake * 8 : 0;
    const shakeY = camera.shake ? (Math.random() - 0.5) * camera.shake * 8 : 0;

    // The camera looks ahead of the car, so the car itself sits below this
    // anchor. In landscape there is little vertical room, so keep it centred.
    const anchorY = this.width > this.height * 1.3 ? 0.46 : 0.56;

    ctx.save();
    ctx.translate(this.width / 2 + shakeX, this.height * anchorY + shakeY);
    ctx.rotate(camera.rotation);
    ctx.scale(scale, scale);
    ctx.translate(-camera.x, -camera.y);

    this._drawGround(ctx, camera, scale);

    // Asphalt + markings
    ctx.fillStyle = '#3c3f45';
    ctx.fill(this.paths.asphalt);
    ctx.lineWidth = 0.28;
    ctx.strokeStyle = '#e9edf2';
    ctx.stroke(this.paths.edge);
    ctx.fillStyle = '#d94b3f';
    ctx.fill(this.paths.kerbA);
    ctx.fillStyle = '#f2f3f5';
    ctx.fill(this.paths.kerbB);

    if (this.showRacingLine) {
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 0.35;
      ctx.strokeStyle = 'rgba(0,229,255,0.55)';
      ctx.stroke(this.paths.racingLine);
      ctx.restore();
    }

    ctx.fillStyle = '#f4f6f8';
    ctx.fill(this.paths.startLine.path);

    this._drawSkids(ctx);

    if (ghost) this._drawGhost(ctx, ghost);
    for (const car of cars) drawCar(ctx, car.transform, car.vehicle);

    ctx.restore();
  }

  _drawGround(ctx, camera, scale) {
    // A subtle grid stands in for terrain texture and sells the sense of speed.
    const viewW = this.width / scale;
    const viewH = this.height / scale;
    const r = Math.hypot(viewW, viewH) * 0.6;
    const step = 8;
    const x0 = Math.floor((camera.x - r) / step) * step;
    const x1 = camera.x + r;
    const y0 = Math.floor((camera.y - r) / step) * step;
    const y1 = camera.y + r;
    ctx.lineWidth = 0.08;
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    for (let x = x0; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    for (let y = y0; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
    ctx.stroke();
  }

  _drawSkids(ctx) {
    ctx.lineCap = 'round';
    for (const it of this.skids.items) {
      ctx.strokeStyle = `rgba(20,20,24,${0.4 * it.life * it.strength})`;
      ctx.lineWidth = 0.22;
      const dx = Math.cos(it.heading), dy = Math.sin(it.heading);
      const px = -dy * it.width * 0.36, py = dx * it.width * 0.36;
      ctx.beginPath();
      ctx.moveTo(it.x + px - dx * 0.5, it.y + py - dy * 0.5);
      ctx.lineTo(it.x + px + dx * 0.5, it.y + py + dy * 0.5);
      ctx.moveTo(it.x - px - dx * 0.5, it.y - py - dy * 0.5);
      ctx.lineTo(it.x - px + dx * 0.5, it.y - py + dy * 0.5);
      ctx.stroke();
    }
  }

  _drawGhost(ctx, ghost) {
    ctx.save();
    ctx.globalAlpha = 0.4;
    drawCar(ctx, ghost.transform, ghost.vehicle, { ghost: true });
    ctx.restore();
  }

  /** Records a skid mark if this car is sliding. Called from the race screen. */
  noteSkid(v) {
    if (v.skid > 0.34 && v.onTrack) {
      this.skids.add(v.x, v.y, v.heading, clamp(v.skid, 0, 1), v.stats.width);
    }
  }

}

/**
 * Draws a car in world coordinates. Standalone so the garage preview and the
 * editor can reuse exactly the same look as the race.
 */
export function drawCar(ctx, tr, v, opts = {}) {
  const st = v.stats;
  const L = st.length, W = st.width;
  const livery = v.livery;

  ctx.save();
  ctx.translate(tr.x, tr.y);
  ctx.rotate(tr.heading);

  if (!opts.ghost) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(ctx, -L / 2 + 0.25, -W / 2 + 0.3, L, W, 0.5);
    ctx.fill();
  }

  // Wheels
  const wheelL = L * 0.19, wheelW = W * 0.17;
  ctx.fillStyle = opts.ghost ? '#8aa' : livery.wheels || '#1b1d22';
  const halfTrack = W / 2 - wheelW / 2;
  for (const [ax, steerable] of [[st.a, true], [-st.b, false]]) {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(ax, side * halfTrack);
      if (steerable) ctx.rotate(v.steer || 0);
      roundRect(ctx, -wheelL / 2, -wheelW / 2, wheelL, wheelW, 0.12);
      ctx.fill();
      ctx.restore();
    }
  }

  // Body
  ctx.fillStyle = opts.ghost ? 'rgba(160,220,255,0.55)' : livery.body;
  roundRect(ctx, -L / 2, -W / 2, L, W, Math.min(0.7, W / 3));
  ctx.fill();

  if (!opts.ghost) {
    drawLivery(ctx, livery, L, W);
    // Glass
    ctx.fillStyle = 'rgba(22,26,32,0.72)';
    roundRect(ctx, -L * 0.08, -W * 0.38, L * 0.3, W * 0.76, 0.3);
    ctx.fill();
    ctx.fillStyle = 'rgba(22,26,32,0.5)';
    roundRect(ctx, -L * 0.36, -W * 0.34, L * 0.16, W * 0.68, 0.25);
    ctx.fill();

    // Lights
    ctx.fillStyle = 'rgba(255,240,190,0.9)';
    ctx.fillRect(L / 2 - 0.28, -W / 2 + 0.16, 0.26, 0.42);
    ctx.fillRect(L / 2 - 0.28, W / 2 - 0.58, 0.26, 0.42);
    ctx.fillStyle = v.input?.brake > 0 ? '#ff4b3a' : 'rgba(150,40,40,0.85)';
    ctx.fillRect(-L / 2 + 0.04, -W / 2 + 0.18, 0.22, 0.4);
    ctx.fillRect(-L / 2 + 0.04, W / 2 - 0.58, 0.22, 0.4);

    if (v.collisionFlash > 0.02) {
      ctx.fillStyle = `rgba(255,255,255,${v.collisionFlash * 0.5})`;
      roundRect(ctx, -L / 2, -W / 2, L, W, 0.6);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawLivery(ctx, livery, L, W) {
  ctx.save();
  ctx.beginPath();
  roundRect(ctx, -L / 2, -W / 2, L, W, Math.min(0.7, W / 3));
  ctx.clip();
  ctx.fillStyle = livery.accent || '#fff';
  switch (livery.pattern) {
    case 'stripe':
      ctx.fillRect(-L / 2, -W * 0.18, L, W * 0.1);
      ctx.fillRect(-L / 2, W * 0.06, L, W * 0.1);
      break;
    case 'duo':
      ctx.fillRect(-L / 2, -W / 2, L * 0.42, W);
      break;
    case 'rally':
      ctx.fillRect(-L / 2, -W / 2, L, W * 0.16);
      ctx.fillRect(-L / 2, W / 2 - W * 0.16, L, W * 0.16);
      ctx.beginPath();
      ctx.arc(-L * 0.06, 0, W * 0.2, 0, TAU);
      ctx.fill();
      break;
    case 'wedge':
      ctx.beginPath();
      ctx.moveTo(L / 2, -W / 2);
      ctx.lineTo(L / 2, W / 2);
      ctx.lineTo(-L * 0.1, 0);
      ctx.closePath();
      ctx.fill();
      break;
    default:
      break;
  }
  ctx.restore();
}

/** Renders a car centred in a small canvas — used by the garage preview. */
export function drawCarPreview(canvas, stats, livery) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const scale = Math.min(w / (stats.length + 1.4), h / (stats.width + 1.4));
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  drawCar(ctx, { x: 0, y: 0, heading: 0 }, { stats, livery, steer: 0, input: { brake: 0 }, collisionFlash: 0 });
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export const PATTERN_NAMES = Object.fromEntries(LIVERY_PATTERNS.map((p) => [p.id, p.name]));
