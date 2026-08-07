/**
 * Car catalogue. These are the *base* characters of each model; upgrades and
 * setup are applied on top in setup.js. Units are SI (kg, metres, watts).
 */
export const CARS = [
  {
    id: 'kuru',
    name: 'Kuru 1.4',
    className: 'Urbano',
    price: 0,
    mass: 940,
    power: 78000,          // ~105 CV
    drive: 'fwd',
    frontWeight: 0.61,
    grip: 1.05,
    cdA: 0.72,
    wheelbase: 2.46,
    length: 3.85,
    width: 1.68,
    downforce: 0.05,
    brakeTorque: 9200,
    topGear: 0.92,
    blurb: 'Ligero y noble. Perdona errores, pero se queda corto en recta.',
    defaultLivery: { body: '#e8443a', accent: '#f7f3ec', pattern: 'stripe', wheels: '#1b1d22' },
  },
  {
    id: 'vulcan',
    name: 'Vulcan GT',
    className: 'Muscle',
    price: 42000,
    mass: 1420,
    power: 246000,         // ~330 CV
    drive: 'rwd',
    frontWeight: 0.53,
    grip: 1.12,
    cdA: 0.86,
    wheelbase: 2.72,
    length: 4.62,
    width: 1.88,
    downforce: 0.09,
    brakeTorque: 13500,
    topGear: 1.12,
    blurb: 'Mucho par atrás. Derrapa con sólo mirarla; premia el contravolante.',
    defaultLivery: { body: '#1f6feb', accent: '#f5f7fa', pattern: 'duo', wheels: '#2b2f36' },
  },
  {
    id: 'tessera',
    name: 'Tessera R4',
    className: 'Turismo AWD',
    price: 78000,
    mass: 1330,
    power: 224000,
    drive: 'awd',
    frontWeight: 0.57,
    grip: 1.24,
    cdA: 0.78,
    wheelbase: 2.63,
    length: 4.42,
    width: 1.82,
    downforce: 0.14,
    brakeTorque: 15200,
    topGear: 1.05,
    blurb: 'Tracción total: sale de las curvas como un cohete. Muy fácil de llevar.',
    defaultLivery: { body: '#1fa96b', accent: '#ffe066', pattern: 'rally', wheels: '#d8dde3' },
  },
  {
    id: 'lynx',
    name: 'Lynx Type-S',
    className: 'Deportivo ligero',
    price: 96000,
    mass: 1010,
    power: 198000,
    drive: 'rwd',
    frontWeight: 0.47,
    grip: 1.28,
    cdA: 0.66,
    wheelbase: 2.38,
    length: 4.05,
    width: 1.79,
    downforce: 0.2,
    brakeTorque: 15800,
    topGear: 1.0,
    blurb: 'Motor central. Gira como un bisturí y castiga el acelerón a destiempo.',
    defaultLivery: { body: '#f5b301', accent: '#111417', pattern: 'wedge', wheels: '#111417' },
  },
  {
    id: 'apex',
    name: 'Apex P1',
    className: 'Prototipo',
    price: 210000,
    mass: 820,
    power: 372000,
    drive: 'rwd',
    frontWeight: 0.45,
    grip: 1.45,
    cdA: 0.6,
    wheelbase: 2.9,
    length: 4.65,
    width: 1.95,
    downforce: 0.42,
    brakeTorque: 21000,
    topGear: 1.18,
    blurb: 'Carga aerodinámica brutal. Sólo brilla si llevas velocidad en curva.',
    defaultLivery: { body: '#7b2ff7', accent: '#00e5ff', pattern: 'wedge', wheels: '#0d0f12' },
  },
];

export const CARS_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));

export function getCar(id) {
  return CARS_BY_ID[id] || CARS[0];
}

export const LIVERY_PATTERNS = [
  { id: 'plain', name: 'Liso' },
  { id: 'stripe', name: 'Franjas' },
  { id: 'duo', name: 'Bicolor' },
  { id: 'rally', name: 'Rally' },
  { id: 'wedge', name: 'Cuña' },
];

export const BODY_COLORS = [
  '#e8443a', '#f5b301', '#1fa96b', '#1f6feb', '#7b2ff7',
  '#ff5da2', '#00e5ff', '#f7f3ec', '#2b2f36', '#8a5a2b',
];

export const WHEEL_COLORS = ['#1b1d22', '#d8dde3', '#f5b301', '#c0392b', '#00e5ff'];
