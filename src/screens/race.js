import { $, el, clear } from '../ui/dom.js';
import { formatTime, clamp, makeRng } from '../core/math.js';
import { GameLoop } from '../core/loop.js';
import { Camera, Renderer } from '../render/renderer.js';
import { HUD } from '../ui/hud.js';
import { Vehicle } from '../game/vehicle.js';
import { Race } from '../game/race.js';
import { AIDriver, aiName, makeFieldSkills } from '../game/ai.js';
import { GhostRecorder, GhostPlayer } from '../game/ghost.js';
import { computeStats } from '../game/setup.js';
import { CARS, getCar } from '../game/cars.js';
import { newCarState } from '../core/storage.js';

const REWARD_BASE = { easy: 900, normal: 1400, hard: 2100, pro: 3200 };

export class RaceScreen {
  constructor(app) {
    this.app = app;
    this.canvas = $('#race-canvas');
    this.renderer = new Renderer(this.canvas);
    this.hud = new HUD();
    this.camera = new Camera();
    this.loop = new GameLoop((dt) => this.update(dt), (a, dt) => this.render(a, dt), 120);
    this.paused = false;
    this.config = null;

    $('#btn-pause').addEventListener('click', () => this.setPaused(true));
    $('#btn-resume').addEventListener('click', () => this.setPaused(false));
    $('#btn-restart').addEventListener('click', () => { this.setPaused(false); this.start(this.config); });
    $('#btn-quit').addEventListener('click', () => this.quit());
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.renderer.resize();
    this.hud.resize();
  }

  /**
   * @param {{track:Track, mode:string, difficulty:string, rivals:number}} config
   */
  start(config) {
    this.config = config;
    const { profile } = this.app;
    const track = config.track;

    // ---- player car --------------------------------------------------------
    const carState = profile.garage[profile.currentCar];
    const model = getCar(profile.currentCar);
    const stats = computeStats(model, carState);
    const player = new Vehicle(stats, {
      livery: carState.livery, name: profile.name, isPlayer: true,
    });

    const entries = [{ vehicle: player, controller: null }];

    // ---- rivals ------------------------------------------------------------
    if (config.mode === 'race') {
      const rng = makeRng(hashString(track.id) + config.rivals);
      const skills = makeFieldSkills(config.rivals, config.difficulty);
      // Opponents drive cars of a similar price bracket so races stay close.
      const pool = CARS.filter((c) => Math.abs(c.price - model.price) < 90000);
      for (let i = 0; i < config.rivals; i++) {
        const rivalModel = pool[Math.floor(rng() * pool.length)] || model;
        const state = newCarState();
        const lvl = Math.round(clamp(skills[i] * 5 - 1 + rng(), 0, 5));
        for (const k of Object.keys(state.upgrades)) state.upgrades[k] = lvl;
        state.livery = { ...rivalModel.defaultLivery, body: rivalColor(rng) };
        const v = new Vehicle(computeStats(rivalModel, state), {
          livery: state.livery, name: aiName(i),
        });
        entries.push({ vehicle: v, controller: new AIDriver(skills[i], (i + 1) * 7919) });
      }
    }

    this.race = new Race(track, entries, {
      laps: config.laps || track.laps,
      mode: config.mode,
    });

    // ---- ghost -------------------------------------------------------------
    this.recorder = new GhostRecorder();
    this.ghost = null;
    const saved = profile.ghosts[track.id];
    if (saved && config.mode !== 'race') {
      const gp = new GhostPlayer(saved);
      if (gp.valid) {
        gp.indexProgress(track);
        const gv = new Vehicle(stats, { livery: carState.livery, name: 'Fantasma' });
        this.ghost = { player: gp, vehicle: gv };
      }
    }

    this.renderer.setTrack(track);
    this.renderer.showRacingLine = !!profile.settings.showRacingLine;
    this.camera.rotates = profile.settings.cameraRotates !== false;
    this.camera.snapTo(player);
    this.hud.attach(this.race, profile.bestLaps[track.id]?.time);
    this.hud.showCentre('¡Preparados!', '', 1.1);

    this.app.controls.setScheme(profile.settings.scheme);
    this.app.controls.sensitivity = profile.settings.sensitivity || 1;
    this.app.controls.setEnabled(true);
    this.setPaused(false);
    this.app.show('race');
    this.resize();
    this.loop.start();
  }

  setPaused(on) {
    this.paused = on;
    $('#pause-overlay').hidden = !on;
    this.loop.timeScale = on ? 0 : 1;
    this.app.controls.setEnabled(!on);
  }

  quit() {
    this.loop.stop();
    this.app.controls.setEnabled(false);
    // A test drive launched from the editor goes back to the editor.
    if (this.config?.returnTo === 'editor') this.app.editor.open(this.app.editor.def);
    else this.app.show(this.config?.returnTo || 'tracks');
  }

  update(dt) {
    if (this.paused) return;
    const race = this.race;
    const input = this.app.controls.sample();
    const player = race.playerEntrant;

    if (input.reset && race.racing) race.respawn(player);

    race.update(dt, input);

    if (race.racing) {
      this.recorder.sample(dt, player.vehicle);
      for (const e of race.entrants) this.renderer.noteSkid(e.vehicle);
    }

    for (const ev of race.drainEvents()) this.onEvent(ev);
  }

  onEvent(ev) {
    const race = this.race;
    switch (ev.type) {
      case 'countdown':
        if (ev.value > 0) this.hud.showCentre(String(ev.value), '', 0.9);
        else this.hud.showCentre('¡YA!', 'go', 0.8);
        break;
      case 'lap':
        this.recorder.commitLap(ev.time);
        if (ev.lap < race.laps) this.hud.toast(`Vuelta ${ev.lap + 1}/${race.laps} · ${formatTime(ev.time)}`);
        break;
      case 'bestlap':
        this.hud.toast(`¡Mejor vuelta! ${formatTime(ev.time)}`);
        break;
      case 'respawn':
        this.hud.showCentre('Reposicionado', 'warn', 0.9);
        break;
      case 'finish':
        this.hud.showCentre('¡META!', 'go', 2);
        break;
      case 'raceover':
        this.finish();
        break;
      default:
        break;
    }
  }

  render(alpha, dt) {
    const race = this.race;
    if (!race) return;
    const player = race.playerEntrant;
    const pv = player.vehicle;

    this.camera.follow(pv, dt);
    if (pv.collisionFlash > 0.3) this.camera.shake = Math.max(this.camera.shake, pv.collisionFlash);

    const cars = race.entrants.map((e) => ({
      vehicle: e.vehicle,
      transform: e.vehicle.renderTransform(alpha),
    }));

    let ghostScene = null;
    let ghostDelta = null;
    if (this.ghost) {
      const t = race.time - player.lapStart;
      const tr = this.ghost.player.at(t);
      if (tr) {
        this.ghost.vehicle.x = tr.x;
        this.ghost.vehicle.y = tr.y;
        this.ghost.vehicle.heading = tr.heading;
        ghostScene = { vehicle: this.ghost.vehicle, transform: tr };
      }
      const covered = player.progress - player.lapStartProgress;
      const ghostTime = this.ghost.player.timeAtDistance(covered);
      if (ghostTime !== null) ghostDelta = t - ghostTime;
    }

    this.renderer.render({
      camera: this.camera,
      cars,
      ghost: ghostScene,
      dt,
      background: race.track.def.tint ? shade(race.track.def.tint, -0.35) : '#20361f',
    });

    this.hud.update(dt, race, player, ghostDelta);
  }

  /** Race is over: persist records, pay out, show the results screen. */
  finish() {
    this.loop.stop();
    this.app.controls.setEnabled(false);
    const race = this.race;
    const player = race.playerEntrant;
    const { profile } = this.app;
    const track = race.track;

    // Records
    const prevBest = profile.bestLaps[track.id]?.time ?? Infinity;
    let record = false;
    if (player.bestLap < prevBest) {
      profile.bestLaps[track.id] = {
        time: player.bestLap,
        car: profile.currentCar,
        date: Date.now(),
      };
      record = true;
    }
    const ghostData = this.recorder.serialize();
    if (ghostData && (!profile.ghosts[track.id] || ghostData.time < profile.ghosts[track.id].time)) {
      profile.ghosts[track.id] = ghostData;
    }

    // Payout
    let reward = 0;
    if (race.mode === 'race') {
      const base = REWARD_BASE[this.config.difficulty] || 1400;
      const podium = [1, 0.68, 0.5, 0.38, 0.3, 0.24][player.position - 1] ?? 0.2;
      reward = Math.round(base * podium * (1 + track.laps * 0.08));
    } else {
      reward = Math.round(400 + (record ? 900 : 0));
    }
    profile.money += reward;
    this.app.save();

    this.showResults(reward, record);
  }

  showResults(reward, record) {
    const race = this.race;
    const player = race.playerEntrant;
    const table = clear($('#results-table'));

    if (race.mode === 'race') {
      $('#results-title').textContent = player.position === 1
        ? '¡Victoria!' : `${player.position}º puesto`;
      for (const r of race.results()) {
        table.append(el('div', { class: `result-row${r.isPlayer ? ' me' : ''}` }, [
          el('span', { class: 'pos', text: `${r.position}º` }),
          el('span', { class: 'dot', style: { background: r.livery.body } }),
          el('span', { text: r.name }),
          el('span', { class: 'time', text: r.time < Infinity ? formatTime(r.time) : `+${race.laps - r.laps} v.` }),
        ]));
      }
    } else {
      $('#results-title').textContent = 'Contrarreloj';
      for (const [i, t] of player.lapTimes.entries()) {
        table.append(el('div', { class: `result-row${t === player.bestLap ? ' me' : ''}` }, [
          el('span', { class: 'pos', text: `V${i + 1}` }),
          el('span', { class: 'dot', style: { background: player.vehicle.livery.body } }),
          el('span', { text: t === player.bestLap ? 'Mejor vuelta' : 'Vuelta' }),
          el('span', { class: 'time', text: formatTime(t) }),
        ]));
      }
    }

    clear($('#results-reward')).append(
      el('div', {}, [
        el('b', { text: `+${reward.toLocaleString('es-ES')} €` }),
        el('span', { class: 'muted', text: record ? '  ·  ¡Récord de circuito!' : '' }),
      ]),
      el('p', { class: 'muted', style: { margin: '6px 0 0', fontSize: '13px' },
        text: `Mejor vuelta: ${formatTime(player.bestLap)} · Tiempo total: ${formatTime(race.time)}` }),
    );

    this.app.show('results');
  }
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rivalColor(rng) {
  const palette = ['#e8443a', '#f5b301', '#1fa96b', '#1f6feb', '#7b2ff7', '#00e5ff', '#ff5da2', '#f7f3ec'];
  return palette[Math.floor(rng() * palette.length)];
}

/** Darkens/lightens a hex colour; used to tint each track's surroundings. */
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
    return clamp(Math.round(v), 0, 255);
  });
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
