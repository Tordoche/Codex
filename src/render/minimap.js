/**
 * Track outline drawing, shared by the in-race minimap and the track-select
 * thumbnails.
 */
export function fitTransform(track, w, h, pad = 6) {
  const b = track.bounds;
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  return {
    scale,
    ox: w / 2 - ((b.minX + b.maxX) / 2) * scale,
    oy: h / 2 - ((b.minY + b.maxY) / 2) * scale,
  };
}

export function drawTrackOutline(ctx, track, w, h, opts = {}) {
  const t = fitTransform(track, w, h, opts.pad ?? 6);
  ctx.save();
  ctx.translate(t.ox, t.oy);
  ctx.scale(t.scale, t.scale);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  const n = track.samples.length;
  ctx.moveTo(track.samples[0].x, track.samples[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(track.samples[i].x, track.samples[i].y);
  ctx.closePath();

  const road = (opts.roadWidth ?? 11) / t.scale * (opts.thin ? 0.35 : 1);
  ctx.strokeStyle = opts.border || 'rgba(255,255,255,0.16)';
  ctx.lineWidth = road * 1.35;
  ctx.stroke();
  ctx.strokeStyle = opts.road || '#3c3f45';
  ctx.lineWidth = road;
  ctx.stroke();

  // Start/finish tick
  const s = track.at(0);
  ctx.strokeStyle = opts.start || '#f4f6f8';
  ctx.lineWidth = 1.6 / t.scale;
  ctx.beginPath();
  ctx.moveTo(s.x - s.nx * s.width / 2, s.y - s.ny * s.width / 2);
  ctx.lineTo(s.x + s.nx * s.width / 2, s.y + s.ny * s.width / 2);
  ctx.stroke();

  ctx.restore();
  return t;
}

export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = null;
    this.dpr = Math.min(devicePixelRatio || 1, 2);
  }

  setTrack(track) {
    this.track = track;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    this.canvas.width = this.w * this.dpr;
    this.canvas.height = this.h * this.dpr;
  }

  /** @param {{x:number,y:number,color:string,isPlayer:boolean}[]} dots */
  draw(dots) {
    if (!this.track) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const t = drawTrackOutline(ctx, this.track, this.w, this.h, {
      road: 'rgba(255,255,255,0.28)', border: 'rgba(0,0,0,0.35)', roadWidth: 9,
    });

    ctx.save();
    ctx.translate(t.ox, t.oy);
    ctx.scale(t.scale, t.scale);
    for (const d of dots) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, (d.isPlayer ? 5.5 : 4) / t.scale, 0, Math.PI * 2);
      ctx.fillStyle = d.color;
      ctx.fill();
      if (d.isPlayer) {
        ctx.lineWidth = 1.8 / t.scale;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
