import { $, showModal } from '../ui/dom.js';
import { clamp, distToSegment } from '../core/math.js';
import { Track } from '../game/track.js';
import { buildTrackPaths } from '../render/renderer.js';

const HIT_RADIUS = 22;       // screen px
const MIN_POINTS = 4;

function ovalTemplate() {
  const pts = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([Math.cos(a) * 160, Math.sin(a) * 100, 12]);
  }
  return pts;
}

/** Compact, URL-safe share code for a track definition. */
export function encodeTrack(def) {
  const compact = {
    n: def.name,
    a: def.author,
    l: def.laps,
    r: def.runoff,
    p: def.points.map(([x, y, w]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(w * 10) / 10]),
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `AR1:${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export function decodeTrack(code) {
  const body = code.trim().replace(/^AR1:/, '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(body);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const compact = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(compact.p) || compact.p.length < 3) throw new Error('Código inválido');
  return {
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: String(compact.n || 'Circuito importado').slice(0, 28),
    author: String(compact.a || 'Comunidad').slice(0, 20),
    laps: clamp(compact.l | 0 || 3, 1, 10),
    runoff: compact.r === 'gravel' ? 'gravel' : 'grass',
    points: compact.p.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0, clamp(Number(p[2]) || 12, 7, 20)]),
    custom: true,
  };
}

export class EditorScreen {
  constructor(app) {
    this.app = app;
    this.canvas = $('#editor-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.view = { x: 0, y: 0, zoom: 1.4 };
    this.tool = 'move';
    this.selected = -1;
    this.pointers = new Map();
    this.def = null;
    this.track = null;
    this.paths = null;
    this.dirty = false;
    this._frame = 0;

    this._bindUi();
    this._bindPointer();
    addEventListener('resize', () => {
      this.resize();
      // Rotating the phone moves the panel from bottom to side; reframe.
      if (this._frame) this.fitView();
    });
  }

  _bindUi() {
    $('#editor-back').addEventListener('click', () => this.exit());
    $('#editor-save').addEventListener('click', () => this.save());
    $('#editor-test').addEventListener('click', () => this.test());
    $('#editor-export').addEventListener('click', () => this.exportCode());
    $('#editor-delete').addEventListener('click', () => this.remove());

    document.querySelector('.editor-tools').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tool]');
      if (!btn) return;
      this.tool = btn.dataset.tool;
      document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b === btn));
    });

    const width = $('#editor-width');
    width.addEventListener('input', () => {
      const w = parseFloat(width.value);
      $('#editor-width-val').textContent = `${w} m`;
      if (this.selected >= 0) this.def.points[this.selected][2] = w;
      else this.def.points.forEach((p) => { p[2] = w; });
      this.rebuild();
    });

    const laps = $('#editor-laps');
    laps.addEventListener('input', () => {
      this.def.laps = parseInt(laps.value, 10);
      $('#editor-laps-val').textContent = String(this.def.laps);
      this.dirty = true;
    });

    $('#editor-name').addEventListener('change', () => {
      this.def.name = $('#editor-name').value.trim() || 'Mi circuito';
      this.dirty = true;
    });
  }

  // ------------------------------------------------------------- lifecycle

  /** @param {object|null} def existing custom track, or null for a new one */
  open(def) {
    this.def = def
      ? JSON.parse(JSON.stringify(def))
      : {
        id: `c-${Date.now().toString(36)}`,
        name: 'Mi circuito',
        author: this.app.profile.name,
        laps: 3,
        runoff: 'grass',
        points: ovalTemplate(),
        custom: true,
      };
    this.selected = -1;
    this.dirty = false;
    $('#editor-name').value = this.def.name;
    $('#editor-laps').value = this.def.laps;
    $('#editor-laps-val').textContent = String(this.def.laps);
    this.app.show('editor');
    this.resize();
    this.rebuild();
    this.fitView();
    this.startRendering();
  }

  exit() {
    this.stopRendering();
    if (this.dirty) {
      this.app.confirm('Salir sin guardar', 'Has hecho cambios. ¿Salir igualmente?')
        .then((ok) => { if (ok) this.app.show('editor-list'); else this.startRendering(); });
    } else {
      this.app.show('editor-list');
    }
  }

  startRendering() {
    if (this._frame) return;
    const tick = () => { this.render(); this._frame = requestAnimationFrame(tick); };
    this._frame = requestAnimationFrame(tick);
  }

  stopRendering() {
    cancelAnimationFrame(this._frame);
    this._frame = 0;
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    this.canvas.width = r.width * dpr;
    this.canvas.height = r.height * dpr;
  }

  /**
   * Frames the whole trazado inside the part of the canvas that isn't covered
   * by the toolbar and the property panel.
   */
  fitView() {
    if (!this.track) return;
    const b = this.track.bounds;
    const bar = document.querySelector('#screen-editor .topbar').getBoundingClientRect();
    const panel = document.querySelector('.editor-props').getBoundingClientRect();
    const sidePanel = panel.width < this.w * 0.8;   // landscape puts it on the right

    const top = bar.height + 44;                    // toolbar sits under the bar
    const right = sidePanel ? panel.width : 0;
    const bottom = sidePanel ? 0 : panel.height;
    const availW = Math.max(80, this.w - right - 32);
    const availH = Math.max(80, this.h - top - bottom - 32);

    const scale = Math.min(availW / (b.maxX - b.minX), availH / (b.maxY - b.minY));
    this.view.zoom = clamp(scale / 2.2, 0.05, 6);

    const s = 2.2 * this.view.zoom;
    const cx = (this.w - right) / 2;
    const cy = top + (this.h - top - bottom) / 2;
    this.view.x = (b.minX + b.maxX) / 2 + (this.w / 2 - cx) / s;
    this.view.y = (b.minY + b.maxY) / 2 + (this.h / 2 - cy) / s;
  }

  rebuild() {
    try {
      this.track = new Track(this.def, { skipRacingLine: true });
      this.paths = buildTrackPaths(this.track);
      this.error = null;
      $('#editor-stats').textContent =
        `${Math.round(this.track.length)} m · ${this.def.points.length} puntos · ${this.def.laps} vueltas`;
    } catch (err) {
      this.error = err.message;
      $('#editor-stats').textContent = err.message;
    }
    this.dirty = true;
  }

  // ---------------------------------------------------------------- input

  _bindPointer() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false });
      if (this.pointers.size === 1) this._onDown(e);
      else this._pinchStart();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 3) p.moved = true;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size >= 2) this._pinchMove();
      else this._onMove(dx, dy);
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && !p.moved) this._onTap(e);
      this.dragIndex = -1;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.zoom = clamp(this.view.zoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.15, 6);
    }, { passive: false });
  }

  toWorld(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const scale = 2.2 * this.view.zoom;
    return {
      x: (cx - r.left - this.w / 2) / scale + this.view.x,
      y: (cy - r.top - this.h / 2) / scale + this.view.y,
    };
  }

  toScreen(x, y) {
    const scale = 2.2 * this.view.zoom;
    return { x: (x - this.view.x) * scale + this.w / 2, y: (y - this.view.y) * scale + this.h / 2 };
  }

  _hitPoint(cx, cy) {
    for (let i = 0; i < this.def.points.length; i++) {
      const p = this.toScreen(this.def.points[i][0], this.def.points[i][1]);
      const r = this.canvas.getBoundingClientRect();
      if (Math.hypot(p.x - (cx - r.left), p.y - (cy - r.top)) < HIT_RADIUS) return i;
    }
    return -1;
  }

  _onDown(e) {
    this.dragIndex = -1;
    if (this.tool !== 'move') return;
    const hit = this._hitPoint(e.clientX, e.clientY);
    if (hit >= 0) {
      this.dragIndex = hit;
      this.select(hit);
    }
  }

  _onMove(dx, dy) {
    const scale = 2.2 * this.view.zoom;
    if (this.dragIndex >= 0) {
      const p = this.def.points[this.dragIndex];
      p[0] += dx / scale;
      p[1] += dy / scale;
      this.rebuild();
    } else {
      this.view.x -= dx / scale;
      this.view.y -= dy / scale;
    }
  }

  _pinchStart() {
    const [a, b] = [...this.pointers.values()];
    this._pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    this._pinchZoom = this.view.zoom;
    this.dragIndex = -1;
  }

  _pinchMove() {
    const [a, b] = [...this.pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (this._pinchDist > 4) {
      this.view.zoom = clamp(this._pinchZoom * (d / this._pinchDist), 0.15, 6);
    }
  }

  _onTap(e) {
    const hit = this._hitPoint(e.clientX, e.clientY);
    const world = this.toWorld(e.clientX, e.clientY);

    if (this.tool === 'delete') {
      if (hit >= 0 && this.def.points.length > MIN_POINTS) {
        this.def.points.splice(hit, 1);
        this.selected = -1;
        this.rebuild();
      }
      return;
    }
    if (this.tool === 'add') {
      const idx = this._nearestSegment(world.x, world.y);
      const width = this.def.points[idx][2];
      this.def.points.splice(idx + 1, 0, [world.x, world.y, width]);
      this.select(idx + 1);
      this.rebuild();
      return;
    }
    this.select(hit);
  }

  /** Index of the control point that starts the closest segment. */
  _nearestSegment(x, y) {
    const pts = this.def.points;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const r = distToSegment(x, y, a[0], a[1], b[0], b[1]);
      if (r.d2 < bestD) { bestD = r.d2; best = i; }
    }
    return best;
  }

  select(i) {
    this.selected = i;
    if (i >= 0) {
      const w = this.def.points[i][2];
      $('#editor-width').value = w;
      $('#editor-width-val').textContent = `${w} m`;
    }
  }

  // --------------------------------------------------------------- actions

  save() {
    this.def.name = $('#editor-name').value.trim() || 'Mi circuito';
    if (this.error) {
      this.app.alert('No se puede guardar', this.error);
      return;
    }
    const list = this.app.profile.customTracks;
    const i = list.findIndex((t) => t.id === this.def.id);
    const copy = JSON.parse(JSON.stringify(this.def));
    if (i >= 0) list[i] = copy; else list.push(copy);
    this.app.save();
    this.dirty = false;
    this.app.alert('Guardado', `«${this.def.name}» está en tus circuitos.`);
  }

  test() {
    if (this.error) {
      this.app.alert('Trazado inválido', this.error);
      return;
    }
    this.stopRendering();
    this.app.startRace({
      track: new Track(this.def),
      mode: 'timeattack',
      difficulty: 'normal',
      rivals: 0,
      laps: 3,
      returnTo: 'editor',
    });
  }

  async exportCode() {
    const code = encodeTrack(this.def);
    await showModal({
      title: 'Código del circuito',
      text: 'Copia este código y compártelo. Quien lo importe tendrá tu trazado.',
      value: code,
      okLabel: 'Listo',
    });
  }

  async remove() {
    const ok = await this.app.confirm('Eliminar circuito', `¿Borrar «${this.def.name}»?`);
    if (!ok) return;
    const list = this.app.profile.customTracks;
    const i = list.findIndex((t) => t.id === this.def.id);
    if (i >= 0) list.splice(i, 1);
    this.app.save();
    this.dirty = false;
    this.stopRendering();
    this.app.show('editor-list');
  }

  // ---------------------------------------------------------------- render

  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#1a2a1c';
    ctx.fillRect(0, 0, this.w, this.h);

    const scale = 2.2 * this.view.zoom;
    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-this.view.x, -this.view.y);

    if (this.paths && !this.error) {
      ctx.fillStyle = '#3c3f45';
      ctx.fill(this.paths.asphalt);
      ctx.lineWidth = 0.3;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.stroke(this.paths.edge);
      ctx.fillStyle = '#f4f6f8';
      ctx.fill(this.paths.startLine.path);
    }

    // Control polygon
    const pts = this.def.points;
    ctx.strokeStyle = 'rgba(0,212,255,0.5)';
    ctx.lineWidth = 0.5 / this.view.zoom;
    ctx.setLineDash([3 / this.view.zoom, 3 / this.view.zoom]);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Handles are drawn in screen space so they stay tappable at any zoom.
    for (let i = 0; i < pts.length; i++) {
      const p = this.toScreen(pts[i][0], pts[i][1]);
      const selected = i === this.selected;
      ctx.beginPath();
      ctx.arc(p.x, p.y, selected ? 11 : 8, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? '#ffcc4d' : selected ? '#ff5a3c' : '#00d4ff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.stroke();
    }

    if (this.error) {
      ctx.fillStyle = '#ff5a3c';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(this.error, this.w / 2, this.h / 2);
    }
  }
}
