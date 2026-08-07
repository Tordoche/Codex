import { $, el } from './dom.js';
import { formatTime, formatDelta, clamp } from '../core/math.js';
import { toKmh } from '../game/setup.js';
import { Minimap } from '../render/minimap.js';

export class HUD {
  constructor() {
    this.position = $('#hud-position');
    this.lap = $('#hud-lap');
    this.time = $('#hud-time');
    this.best = $('#hud-best');
    this.delta = $('#hud-delta');
    this.speed = $('#hud-speed');
    this.tyres = $('#hud-tyres');
    this.centre = $('#centre-msg');
    this.toasts = $('#toast-stack');
    this.minimap = new Minimap($('#minimap'));
    this._centreTimer = 0;
  }

  attach(race, referenceLap) {
    this.race = race;
    this.referenceLap = referenceLap;   // best known lap time, for the delta
    this.minimap.setTrack(race.track);
    this.position.querySelector('small').textContent = `/${race.entrants.length}`;
    this.lap.querySelector('small').textContent = `/${race.laps}`;
    this.best.textContent = referenceLap ? `Mejor ${formatTime(referenceLap)}` : 'Mejor —';
    this.delta.textContent = '';
    this.centre.className = 'centre-msg';
    this.toasts.replaceChildren();
  }

  showCentre(text, variant = '', seconds = 1) {
    this.centre.textContent = text;
    this.centre.className = `centre-msg show ${variant}`;
    this._centreTimer = seconds;
  }

  toast(text) {
    const node = el('div', { class: 'toast', text });
    this.toasts.append(node);
    setTimeout(() => node.remove(), 2200);
  }

  update(dt, race, player, ghostDelta) {
    if (this._centreTimer > 0) {
      this._centreTimer -= dt;
      if (this._centreTimer <= 0) this.centre.classList.remove('show');
    }

    const v = player.vehicle;
    this.position.querySelector('b').textContent = player.position;
    this.lap.querySelector('b').textContent = clamp(player.lap + 1, 1, race.laps);
    this.time.textContent = formatTime(race.time - player.lapStart);
    this.speed.textContent = Math.round(toKmh(Math.abs(v.vLong)));

    const wearPct = (1 - v.tyreWear) * 100;
    this.tyres.style.width = `${wearPct}%`;
    this.tyres.style.background = wearPct > 60 ? 'var(--good)' : wearPct > 30 ? 'var(--warn)' : 'var(--accent)';

    if (player.bestLap < Infinity) this.best.textContent = `Mejor ${formatTime(player.bestLap)}`;

    if (ghostDelta !== null && ghostDelta !== undefined) {
      this.delta.textContent = formatDelta(ghostDelta);
      this.delta.className = `t-delta ${ghostDelta < 0 ? 'faster' : 'slower'}`;
    } else if (player.wrongWay) {
      this.delta.textContent = '¡Dirección contraria!';
      this.delta.className = 't-delta slower';
    } else {
      this.delta.textContent = '';
      this.delta.className = 't-delta';
    }

    const dots = race.entrants.map((e) => ({
      x: e.vehicle.x, y: e.vehicle.y,
      color: e.vehicle.isPlayer ? '#fff' : e.vehicle.livery.body,
      isPlayer: e.vehicle.isPlayer,
    }));
    this.minimap.draw(dots);
  }

  resize() {
    this.minimap.resize();
  }
}
