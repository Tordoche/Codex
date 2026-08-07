import { DEFAULT_SETUP } from '../game/setup.js';

const KEY = 'apex-rivals.profile.v1';

function defaultProfile() {
  return {
    name: 'Piloto',
    money: 25000,
    currentCar: 'kuru',
    /** carId -> { upgrades, setup, livery } */
    garage: {
      kuru: newCarState(),
    },
    /** `${trackId}:${carId}` -> seconds  and  `${trackId}` -> best overall */
    bestLaps: {},
    /** trackId -> serialized ghost */
    ghosts: {},
    customTracks: [],
    settings: {
      scheme: 'buttons',
      sensitivity: 1,
      sound: true,
      cameraRotates: true,
      showRacingLine: false,
    },
  };
}

export function newCarState() {
  return {
    upgrades: { engine: 0, turbo: 0, tyres: 0, brakes: 0, weight: 0, gearbox: 0 },
    setup: { ...DEFAULT_SETUP },
    livery: { body: '#e8443a', accent: '#f7f3ec', pattern: 'stripe', wheels: '#1b1d22' },
  };
}

/** Fills in keys added by newer versions without wiping existing saves. */
function migrate(p) {
  const base = defaultProfile();
  const out = { ...base, ...p };
  out.settings = { ...base.settings, ...(p.settings || {}) };
  out.garage = { ...(p.garage || {}) };
  for (const car of Object.values(out.garage)) {
    const d = newCarState();
    car.upgrades = { ...d.upgrades, ...(car.upgrades || {}) };
    car.setup = { ...d.setup, ...(car.setup || {}) };
    car.livery = { ...d.livery, ...(car.livery || {}) };
  }
  if (!out.garage[out.currentCar]) {
    out.currentCar = Object.keys(out.garage)[0] || 'kuru';
    if (!out.garage[out.currentCar]) out.garage[out.currentCar] = newCarState();
  }
  return out;
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    return migrate(JSON.parse(raw));
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
    return true;
  } catch {
    // Quota exceeded (usually ghosts) — drop them and retry once.
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...profile, ghosts: {} }));
      return true;
    } catch {
      return false;
    }
  }
}

export function resetProfile() {
  localStorage.removeItem(KEY);
  return defaultProfile();
}
