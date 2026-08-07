import test from 'node:test';
import assert from 'node:assert/strict';

import { Vehicle } from '../src/game/vehicle.js';
import { computeStats, DEFAULT_SETUP, toKmh, upgradeCost } from '../src/game/setup.js';
import { CARS, getCar } from '../src/game/cars.js';
import { SURFACES } from '../src/game/track.js';

const ASPHALT = { grip: 1, drag: 0, onTrack: true };
const DT = 1 / 120;

function makeCar(carId, { setup = {}, upgrades = {} } = {}) {
  const state = {
    setup: { ...DEFAULT_SETUP, ...setup },
    upgrades: { engine: 0, turbo: 0, tyres: 0, brakes: 0, weight: 0, gearbox: 0, ...upgrades },
  };
  return new Vehicle(computeStats(getCar(carId), state));
}

/** Runs the car flat out in a straight line and reports distance and speed. */
function drag(v, seconds, input = { steer: 0, throttle: 1, brake: 0, handbrake: false }) {
  Object.assign(v.input, input);
  const startX = v.x;
  for (let t = 0; t < seconds; t += DT) v.step(DT, ASPHALT);
  return { distance: Math.abs(v.x - startX), speed: v.speed };
}

test('el coche acelera desde parado y se estabiliza cerca de su punta', () => {
  const v = makeCar('tessera');
  v.placeAt(0, 0, 0, 0);
  const { speed } = drag(v, 45);
  assert.ok(speed > 40, `apenas llegó a ${toKmh(speed).toFixed(0)} km/h`);
  assert.ok(speed <= v.stats.topSpeed * 1.05, `superó su punta teórica: ${speed} > ${v.stats.topSpeed}`);
  assert.ok(speed > v.stats.topSpeed * 0.85, `no se acerca a la punta: ${speed} vs ${v.stats.topSpeed}`);
});

test('frenar detiene el coche en una distancia coherente', () => {
  const v = makeCar('tessera');
  v.placeAt(0, 0, 0, 30);
  Object.assign(v.input, { steer: 0, throttle: 0, brake: 1, handbrake: false });
  const start = v.x;
  let t = 0;
  while (v.speed > 0.5 && t < 20) { v.step(DT, ASPHALT); t += DT; }
  const distance = v.x - start;
  assert.ok(v.speed <= 0.5, 'no llegó a detenerse');
  // 30 m/s con ~1.2 g son unos 38 m; damos margen generoso a ambos lados.
  assert.ok(distance > 20 && distance < 90, `distancia de frenado ${distance.toFixed(1)} m`);
});

test('girar el volante produce guiñada y trayectoria curva', () => {
  const v = makeCar('kuru');
  v.placeAt(0, 0, 0, 22);
  Object.assign(v.input, { steer: 1, throttle: 0.3, brake: 0, handbrake: false });
  for (let t = 0; t < 2; t += DT) v.step(DT, ASPHALT);
  assert.ok(v.yawRate > 0.05, `no gira: yawRate ${v.yawRate}`);
  assert.ok(v.heading > 0.2, `no cambió de rumbo: ${v.heading}`);
  assert.ok(Math.abs(v.y) > 3, 'no se desplazó lateralmente');
});

test('salirse a la hierba cuesta velocidad, agarre y tiempo', () => {
  const GRASS = { ...SURFACES.grass, onTrack: false };
  const run = (surface, input, seconds, speed0 = 25) => {
    const v = makeCar('tessera');
    v.placeAt(0, 0, 0, speed0);
    Object.assign(v.input, { steer: 0, throttle: 0, brake: 0, handbrake: false, ...input });
    for (let t = 0; t < seconds; t += DT) v.step(DT, surface);
    return v;
  };

  // A fondo: en hierba se gana mucha menos velocidad.
  const road = run(ASPHALT, { throttle: 1 }, 3);
  const grass = run(GRASS, { throttle: 1 }, 3);
  assert.ok(grass.speed < road.speed - 4,
    `hierba ${grass.speed.toFixed(1)} vs asfalto ${road.speed.toFixed(1)} m/s`);

  // Sin gas: la hierba frena el coche mucho más rápido.
  const coastRoad = run(ASPHALT, {}, 3);
  const coastGrass = run(GRASS, {}, 3);
  assert.ok(coastGrass.speed < coastRoad.speed - 5,
    `inercia hierba ${coastGrass.speed.toFixed(1)} vs asfalto ${coastRoad.speed.toFixed(1)} m/s`);

  // Y no se puede girar igual: menor aceleración lateral disponible.
  const turnRoad = run(ASPHALT, { steer: 0.8 }, 1.2);
  const turnGrass = run(GRASS, { steer: 0.8 }, 1.2);
  assert.ok(Math.abs(turnGrass.heading) < Math.abs(turnRoad.heading) * 0.85,
    'la hierba debería recortar el giro disponible');
});

test('la relación corta acelera más y la larga corre más', () => {
  const short = makeCar('vulcan', { setup: { gearing: 0 } });
  const long = makeCar('vulcan', { setup: { gearing: 1 } });
  short.placeAt(0, 0, 0, 0);
  long.placeAt(0, 0, 0, 0);
  const a = drag(short, 5);
  const b = drag(long, 5);
  assert.ok(a.distance > b.distance, `corta ${a.distance.toFixed(1)} m vs larga ${b.distance.toFixed(1)} m`);
  assert.ok(long.stats.topSpeed > short.stats.topSpeed * 1.15, 'la relación larga no sube la punta');
});

test('más carga aerodinámica da más agarre en curva y menos punta', () => {
  const lowAero = makeCar('apex', { setup: { aero: 0 } });
  const highAero = makeCar('apex', { setup: { aero: 1 } });
  assert.ok(highAero.stats.topSpeed < lowAero.stats.topSpeed, 'la carga no penaliza la punta');

  // Misma entrada de volante a alta velocidad: con carga el coche gira más.
  const turn = (v) => {
    v.placeAt(0, 0, 0, 60);
    Object.assign(v.input, { steer: 0.7, throttle: 0.5, brake: 0, handbrake: false });
    for (let t = 0; t < 1.5; t += DT) v.step(DT, ASPHALT);
    return Math.abs(v.heading);
  };
  assert.ok(turn(highAero) > turn(lowAero), 'la carga aerodinámica no mejora el giro');
});

test('las mejoras hacen el coche objetivamente mejor', () => {
  const stock = computeStats(getCar('kuru'), { setup: DEFAULT_SETUP, upgrades: {} });
  const tuned = computeStats(getCar('kuru'), {
    setup: DEFAULT_SETUP,
    upgrades: { engine: 5, turbo: 5, tyres: 5, brakes: 5, weight: 5, gearbox: 5 },
  });
  assert.ok(tuned.power > stock.power);
  assert.ok(tuned.mass < stock.mass);
  assert.ok(tuned.gripFront > stock.gripFront);
  assert.ok(tuned.brakeForce > stock.brakeForce);
  assert.ok(tuned.topSpeed > stock.topSpeed);
  for (const key of Object.keys(stock.ratings)) {
    assert.ok(tuned.ratings[key] >= stock.ratings[key], `la mejora empeoró «${key}»`);
  }
});

test('el compuesto blando agarra más que el duro', () => {
  const soft = computeStats(getCar('lynx'), { setup: { ...DEFAULT_SETUP, compound: 'soft' }, upgrades: {} });
  const hard = computeStats(getCar('lynx'), { setup: { ...DEFAULT_SETUP, compound: 'hard' }, upgrades: {} });
  assert.ok(soft.gripFront > hard.gripFront);
  assert.ok(soft.tyreWear > hard.tyreWear);
});

test('cada coche del catálogo produce parámetros válidos', () => {
  for (const model of CARS) {
    const st = computeStats(model, { setup: DEFAULT_SETUP, upgrades: {} });
    for (const [k, val] of Object.entries(st)) {
      if (typeof val === 'number') assert.ok(Number.isFinite(val), `${model.id}.${k} no es finito`);
    }
    assert.ok(st.topSpeed > 30 && st.topSpeed < 130, `${model.id}: punta ${toKmh(st.topSpeed)} km/h`);
    assert.ok(Math.abs(st.a + st.b - st.wheelbase) < 1e-9, `${model.id}: geometría inconsistente`);
  }
});

test('el coste de mejora sube con el nivel y es infinito al máximo', () => {
  assert.ok(upgradeCost('engine', 0) < upgradeCost('engine', 4));
  assert.equal(upgradeCost('engine', 5), Infinity);
});

test('la simulación es determinista', () => {
  const run = () => {
    const v = makeCar('vulcan');
    v.placeAt(0, 0, 0, 15);
    for (let t = 0; t < 4; t += DT) {
      Object.assign(v.input, { steer: Math.sin(t * 2), throttle: 1, brake: 0, handbrake: false });
      v.step(DT, ASPHALT);
    }
    return [v.x, v.y, v.heading, v.speed];
  };
  assert.deepEqual(run(), run());
});
