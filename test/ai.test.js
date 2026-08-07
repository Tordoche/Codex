import test from 'node:test';
import assert from 'node:assert/strict';

import { Track } from '../src/game/track.js';
import { OFFICIAL_TRACKS } from '../src/data/tracks.js';
import { Vehicle } from '../src/game/vehicle.js';
import { Race } from '../src/game/race.js';
import { AIDriver, buildSpeedProfile } from '../src/game/ai.js';
import { computeStats, DEFAULT_SETUP } from '../src/game/setup.js';
import { CARS, getCar } from '../src/game/cars.js';

const DT = 1 / 120;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false };

function simulate(track, carId, { laps = 3, skill = 0.9, limit = 500 } = {}) {
  const stats = computeStats(getCar(carId), { setup: DEFAULT_SETUP, upgrades: {} });
  const v = new Vehicle(stats, { name: carId });
  const race = new Race(track, [{ vehicle: v, controller: new AIDriver(skill, 7) }], { laps });
  let t = 0;
  while (race.state !== 'finished' && t < limit) {
    race.update(DT, IDLE);
    t += limit === 0 ? 1 : DT;
  }
  return { race, entrant: race.entrants[0], elapsed: t };
}

const tracks = OFFICIAL_TRACKS.map((def) => new Track(def));

test('ningún circuito oficial tiene curvas más cerradas de lo conducible', () => {
  for (const track of tracks) {
    let minR = Infinity;
    for (const s of track.samples) minR = Math.min(minR, 1 / Math.max(Math.abs(s.curvature), 1e-6));
    assert.ok(minR > 12, `${track.id}: radio mínimo ${minR.toFixed(1)} m, demasiado cerrado`);
  }
});

test('la IA completa la carrera con todos los coches en todos los circuitos', () => {
  for (const track of tracks) {
    for (const model of CARS) {
      const { entrant, elapsed } = simulate(track, model.id);
      assert.equal(entrant.lap, 3, `${track.id} / ${model.id}: sólo ${entrant.lap} vueltas en ${elapsed.toFixed(0)} s`);
      assert.ok(entrant.offTrackTime < 6,
        `${track.id} / ${model.id}: ${entrant.offTrackTime.toFixed(1)} s fuera de pista`);
      assert.ok(entrant.bestLap > 10 && entrant.bestLap < 200,
        `${track.id} / ${model.id}: vuelta rápida irreal (${entrant.bestLap.toFixed(1)} s)`);
    }
  }
});

test('los coches más rápidos hacen tiempos más rápidos', () => {
  const track = tracks[0];
  const times = CARS.map((c) => simulate(track, c.id).entrant.bestLap);
  // El catálogo está ordenado de menos a más prestaciones.
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] < times[i - 1],
      `${CARS[i].name} (${times[i].toFixed(2)}s) debería batir a ${CARS[i - 1].name} (${times[i - 1].toFixed(2)}s)`);
  }
});

test('un piloto experto es más rápido que uno novato', () => {
  const track = tracks[0];
  const rookie = simulate(track, 'tessera', { skill: 0.5 }).entrant.bestLap;
  const pro = simulate(track, 'tessera', { skill: 1 }).entrant.bestLap;
  assert.ok(pro < rookie, `pro ${pro.toFixed(2)}s no bate al novato ${rookie.toFixed(2)}s`);
});

test('el perfil de velocidad frena antes de las curvas, no dentro', () => {
  const track = tracks[1];
  const stats = computeStats(getCar('lynx'), { setup: DEFAULT_SETUP, upgrades: {} });
  const profile = buildSpeedProfile(track, stats, 0.9);

  // En cada punto, la velocidad objetivo debe ser alcanzable frenando desde la
  // del punto anterior: v[i]² <= v[i-1]² + 2·a·ds con el margen del perfil.
  const n = profile.speeds.length;
  const maxDecel = stats.brakeForce / stats.mass * 1.2;
  for (let i = 0; i < n; i++) {
    const prev = profile.speeds[(i - 1 + n) % n];
    const here = profile.speeds[i];
    if (here >= prev) continue;
    const needed = (prev * prev - here * here) / (2 * track.step);
    assert.ok(needed <= maxDecel + 1e-6,
      `en s=${(i * track.step).toFixed(0)} exige ${needed.toFixed(1)} m/s² y sólo hay ${maxDecel.toFixed(1)}`);
  }
});

test('una carrera con rivales termina y da una clasificación coherente', () => {
  const track = tracks[0];
  const entries = CARS.slice(0, 4).map((model, i) => {
    const stats = computeStats(model, { setup: DEFAULT_SETUP, upgrades: {} });
    const v = new Vehicle(stats, { name: model.name, isPlayer: i === 0 });
    return { vehicle: v, controller: new AIDriver(0.85, (i + 1) * 13) };
  });
  const race = new Race(track, entries, { laps: 2 });
  let t = 0;
  while (race.state !== 'finished' && t < 400) { race.update(DT, IDLE); t += DT; }

  assert.equal(race.state, 'finished', 'la carrera no terminó');
  const results = race.results();
  assert.equal(results.length, 4);
  assert.deepEqual(results.map((r) => r.position), [1, 2, 3, 4]);
  for (let i = 1; i < results.length; i++) {
    assert.ok(results[i].time >= results[i - 1].time, 'la clasificación no está ordenada por tiempo');
  }
});

test('no se cuenta la vuelta si se saltan los checkpoints', () => {
  const track = tracks[0];
  const stats = computeStats(getCar('kuru'), { setup: DEFAULT_SETUP, upgrades: {} });
  const v = new Vehicle(stats, { isPlayer: true });
  const race = new Race(track, [{ vehicle: v, controller: null }], { laps: 3 });
  race.update(DT, IDLE);
  const e = race.entrants[0];

  // Teletransporte justo antes de meta sin haber recorrido el circuito.
  const p = track.at(track.length - 4);
  v.placeAt(p.x, p.y, Math.atan2(p.ty, p.tx), 20);
  e.sPrev = track.length - 4;
  e.checkpointsHit.clear();
  race.state = 'racing';
  for (let i = 0; i < 120; i++) race.update(DT, { ...IDLE, throttle: 1 });

  assert.equal(e.lap, 0, 'contó una vuelta sin pasar por los checkpoints');
});
