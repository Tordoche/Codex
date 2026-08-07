import { clamp, lerp } from '../core/math.js';

export const G = 9.81;
export const AIR_DENSITY = 1.225;

/**
 * Single source of truth for "what makes a car fast".
 * model + upgrades + setup  ->  effective physics parameters.
 * Balancing happens here and nowhere else.
 */

export const DEFAULT_SETUP = {
  gearing: 0.5,       // 0 = corta (acelera), 1 = larga (punta)
  aero: 0.45,         // 0 = poca carga, 1 = mucha carga
  suspension: 0.5,    // 0 = blanda, 1 = dura
  brakeBias: 0.55,    // fracción de frenada al eje delantero
  pressure: 0.5,      // presión de neumáticos
  compound: 'medium', // soft | medium | hard
};

export const SETUP_DEFS = [
  {
    key: 'gearing', name: 'Relación de cambio', min: 'Corta', max: 'Larga',
    help: 'Corta acelera mejor; larga sube la velocidad punta.',
  },
  {
    key: 'aero', name: 'Carga aerodinámica', min: 'Baja', max: 'Alta',
    help: 'Más carga = más agarre en curva rápida, pero menos punta.',
  },
  {
    key: 'suspension', name: 'Suspensión', min: 'Blanda', max: 'Dura',
    help: 'Dura gira más rápido de morro; blanda da más agarre y estabilidad.',
  },
  {
    key: 'brakeBias', name: 'Reparto de frenada', min: 'Atrás', max: 'Delante',
    help: 'Hacia atrás frena más corto pero se va de culo; hacia delante es seguro.',
  },
  {
    key: 'pressure', name: 'Presión neumáticos', min: 'Baja', max: 'Alta',
    help: 'La presión media da el máximo agarre; alta rueda mejor en recta.',
  },
];

export const COMPOUNDS = [
  { id: 'soft', name: 'Blando', grip: 1.07, wear: 1.7, warmup: 0.6 },
  { id: 'medium', name: 'Medio', grip: 1.0, wear: 1.0, warmup: 1.0 },
  { id: 'hard', name: 'Duro', grip: 0.945, wear: 0.55, warmup: 1.5 },
];

export const COMPOUNDS_BY_ID = Object.fromEntries(COMPOUNDS.map((c) => [c.id, c]));

export const UPGRADES = [
  { key: 'engine', name: 'Motor', maxLevel: 5, baseCost: 4500, help: 'Más potencia en todo el rango.' },
  { key: 'turbo', name: 'Turbo', maxLevel: 5, baseCost: 5200, help: 'Empuje extra a media y alta velocidad.' },
  { key: 'tyres', name: 'Neumáticos', maxLevel: 5, baseCost: 3800, help: 'Sube el agarre máximo de los cuatro ejes.' },
  { key: 'brakes', name: 'Frenos', maxLevel: 5, baseCost: 3000, help: 'Frenadas más cortas y estables.' },
  { key: 'weight', name: 'Aligerado', maxLevel: 5, baseCost: 5600, help: 'Menos peso: mejor en todo, sobre todo al girar.' },
  { key: 'gearbox', name: 'Transmisión', maxLevel: 5, baseCost: 4100, help: 'Menos pérdidas: acelera antes al salir de curva.' },
];

export const UPGRADES_BY_KEY = Object.fromEntries(UPGRADES.map((u) => [u.key, u]));

/** Cost of taking `key` from `level` to `level + 1`. */
export function upgradeCost(key, level) {
  const def = UPGRADES_BY_KEY[key];
  if (!def || level >= def.maxLevel) return Infinity;
  return Math.round(def.baseCost * Math.pow(1.55, level));
}

/** Numerically solves P = ½·ρ·CdA·v³ + Crr·m·g·v for v. */
function solveTopSpeed(power, cdA, crr, mass) {
  let lo = 1, hi = 200;
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2;
    const need = 0.5 * AIR_DENSITY * cdA * v * v * v + crr * mass * G * v;
    if (need > power) hi = v; else lo = v;
  }
  return (lo + hi) / 2;
}

/**
 * @param {object} model entry from CARS
 * @param {{upgrades:object, setup:object}} state per-car saved state
 * @returns {object} effective physics parameters consumed by Vehicle
 */
export function computeStats(model, state) {
  const up = state?.upgrades || {};
  const s = { ...DEFAULT_SETUP, ...(state?.setup || {}) };
  const lvl = (k) => clamp(up[k] || 0, 0, 5);

  // ---- upgrades ----------------------------------------------------------
  const mass = model.mass * (1 - 0.028 * lvl('weight'));
  const power = model.power * (1 + 0.055 * lvl('engine')) * (1 + 0.042 * lvl('turbo'));
  const gripUp = 1 + 0.032 * lvl('tyres');
  const brakeTorque = model.brakeTorque * (1 + 0.062 * lvl('brakes'));
  const driveEfficiency = 0.88 + 0.022 * lvl('gearbox');

  // ---- setup -------------------------------------------------------------
  const compound = COMPOUNDS_BY_ID[s.compound] || COMPOUNDS_BY_ID.medium;

  // Pressure: peak grip in the middle, less rolling drag when high.
  const pressureOffset = s.pressure - 0.5;
  const gripPressure = 1 - 0.5 * pressureOffset * pressureOffset;
  const rollingResistance = lerp(0.019, 0.011, s.pressure);

  // Suspension: stiff turns in faster but gives up mechanical grip.
  const responsiveness = lerp(0.82, 1.24, s.suspension);
  const gripMechanical = lerp(1.05, 0.955, s.suspension);

  // Gearing trades launch force for top speed.
  const accelFactor = lerp(1.2, 0.86, s.gearing);
  const topSpeedFactor = lerp(0.84, 1.16, s.gearing);

  // Aero: downforce area up, but drag with it.
  const downforceArea = model.downforce * lerp(0.35, 1.85, s.aero);
  const cdA = model.cdA * lerp(0.9, 1.32, s.aero);

  const grip = model.grip * gripUp * compound.grip * gripPressure * gripMechanical;

  const topSpeed = solveTopSpeed(power * driveEfficiency, cdA, rollingResistance, mass)
    * topSpeedFactor * model.topGear;

  // ---- geometry ----------------------------------------------------------
  const L = model.wheelbase;
  const a = L * (1 - model.frontWeight); // CG -> front axle
  const b = L * model.frontWeight;       // CG -> rear axle
  const inertia = mass * (model.length * model.length + model.width * model.width) / 12 * 1.08;

  // Cornering stiffness scales with the load each axle carries.
  const cornerFront = 9.2 * responsiveness * model.frontWeight * 2;
  const cornerRear = 9.2 * (1.06 - 0.06 * s.suspension) * (1 - model.frontWeight) * 2;

  const stats = {
    id: model.id,
    mass, inertia, a, b, wheelbase: L,
    length: model.length, width: model.width,
    drive: model.drive,
    frontWeight: model.frontWeight,
    power: power * driveEfficiency,
    maxTractiveForce: (power * driveEfficiency) / 7.5 * accelFactor,
    accelFactor,
    topSpeed,
    brakeForce: brakeTorque * (1 + 0.15 * (mass / 1200)),
    brakeBias: lerp(0.34, 0.76, s.brakeBias),
    gripFront: grip * (1 + 0.03 * (0.5 - model.frontWeight)),
    gripRear: grip * (1 - 0.03 * (0.5 - model.frontWeight)),
    cornerFront, cornerRear,
    cdA, downforceArea, rollingResistance,
    tyreWear: compound.wear,
    compound: compound.id,
    steerMax: 0.62 - 0.1 * (L - 2.5),
    steerSpeed: 3.0 * responsiveness,
  };
  stats.ratings = ratings(stats);
  return stats;
}

/** 0..100 bars for the garage UI. */
function ratings(st) {
  const power2weight = st.power / st.mass;                       // W/kg
  const accel = clamp(power2weight / 260 * 100 * st.accelFactor, 0, 100);
  const speed = clamp((st.topSpeed - 38) / 62 * 100, 0, 100);
  const gripAvg = (st.gripFront + st.gripRear) / 2;
  const gripR = clamp((gripAvg - 0.85) / 0.75 * 100, 0, 100);
  const braking = clamp(st.brakeForce / st.mass / 16 * 100, 0, 100);
  const handling = clamp((st.steerSpeed * 14 + (1400 - st.mass) / 14), 0, 100);
  return {
    'Aceleración': Math.round(accel),
    'Punta': Math.round(speed),
    'Agarre': Math.round(gripR),
    'Frenada': Math.round(braking),
    'Manejo': Math.round(handling),
  };
}

/** km/h helper for the UI. */
export const toKmh = (ms) => ms * 3.6;
