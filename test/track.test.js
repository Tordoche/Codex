import test from 'node:test';
import assert from 'node:assert/strict';

import { Track } from '../src/game/track.js';
import { OFFICIAL_TRACKS } from '../src/data/tracks.js';
import { encodeTrack, decodeTrack } from '../src/editor/editor.js';

const track = new Track(OFFICIAL_TRACKS[0]);

test('el trazado se cierra y mide una longitud razonable', () => {
  assert.ok(track.length > 500 && track.length < 3000, `longitud ${track.length}`);
  const first = track.samples[0];
  const last = track.samples[track.samples.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y);
  assert.ok(gap < track.step * 1.5, `hueco de cierre ${gap}`);
});

test('un punto sobre el eje da desviación lateral casi nula', () => {
  for (let s = 0; s < track.length; s += 37) {
    const p = track.at(s);
    const q = track.query(p.x, p.y);
    assert.ok(Math.abs(q.lateral) < 0.6, `lateral ${q.lateral} en s=${s}`);
    assert.ok(q.onTrack);
    assert.ok(Math.abs(track.deltaS(q.s, s)) < track.step * 1.5, `s recuperada ${q.s} vs ${s}`);
  }
});

test('fuera del asfalto se detecta como tal', () => {
  const p = track.at(120);
  const off = {
    x: p.x + p.nx * (p.width / 2 + 4),
    y: p.y + p.ny * (p.width / 2 + 4),
  };
  const q = track.query(off.x, off.y);
  assert.equal(q.onTrack, false);
  assert.notEqual(track.surfaceAt(q).grip, 1);
});

test('deltaS toma siempre el camino corto', () => {
  assert.ok(Math.abs(track.deltaS(track.length - 5, 5) - 10) < 1e-6);
  assert.ok(Math.abs(track.deltaS(5, track.length - 5) + 10) < 1e-6);
});

test('la trazada de referencia se mantiene dentro del asfalto', () => {
  for (const p of track.racingLine) {
    const q = track.query(p.x, p.y);
    assert.ok(Math.abs(q.lateral) <= q.width / 2, `trazada fuera: ${q.lateral} de ${q.width / 2}`);
  }
});

test('la parrilla de salida coloca los coches sobre la pista', () => {
  for (const slot of track.startGrid(6)) {
    const q = track.query(slot.x, slot.y);
    assert.ok(q.onTrack, 'coche fuera de pista en la salida');
  }
});

test('todos los circuitos oficiales se construyen', () => {
  for (const def of OFFICIAL_TRACKS) {
    const t = new Track(def);
    assert.ok(t.checkpoints.length >= 6, `${def.id} sin checkpoints`);
    assert.ok(t.length > 300, `${def.id} demasiado corto`);
  }
});

test('el código de circuito va y vuelve sin perder el trazado', () => {
  const def = OFFICIAL_TRACKS[1];
  const decoded = decodeTrack(encodeTrack(def));
  assert.equal(decoded.name, def.name);
  assert.equal(decoded.laps, def.laps);
  assert.equal(decoded.points.length, def.points.length);
  for (let i = 0; i < def.points.length; i++) {
    assert.ok(Math.abs(decoded.points[i][0] - def.points[i][0]) < 0.11);
    assert.ok(Math.abs(decoded.points[i][1] - def.points[i][1]) < 0.11);
  }
});
