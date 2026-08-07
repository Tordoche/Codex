/**
 * Official circuits. Points are [x, y, width] in metres; the spline through
 * them is closed, so the last point joins back to the first.
 */
export const OFFICIAL_TRACKS = [
  {
    id: 'puerto-chico',
    name: 'Puerto Chico',
    author: 'Oficial',
    country: 'Costa',
    laps: 3,
    difficulty: 1,
    runoff: 'grass',
    tint: '#2b7a5c',
    blurb: 'Trazado corto y ancho con una chicane rápida. Ideal para empezar.',
    points: [
      [-140, 90, 14], [-20, 92, 14], [100, 88, 14], [175, 66, 13],
      [200, 18, 13], [182, -30, 13], [130, -56, 13], [66, -62, 12],
      [26, -92, 11], [-24, -70, 11], [-96, -60, 13], [-160, -44, 13],
      [-196, 4, 13], [-186, 62, 14],
    ],
  },
  {
    id: 'sierra-alta',
    name: 'Sierra Alta',
    author: 'Oficial',
    country: 'Montaña',
    laps: 3,
    difficulty: 3,
    runoff: 'gravel',
    tint: '#6b5b3e',
    blurb: 'Curvas enlazadas, dos horquillas y una recta que engaña. Exige reglaje.',
    points: [
      [-260, 140, 12], [-120, 150, 12], [-30, 120, 12], [40, 150, 12],
      [150, 160, 12], [250, 120, 12], [280, 40, 11], [230, -10, 10],
      [150, -6, 10], [96, -50, 10], [130, -110, 11], [60, -150, 11],
      [-30, -130, 12], [-60, -60, 11], [-130, -30, 10], [-190, -70, 10],
      [-260, -40, 11], [-300, 30, 12], [-310, 100, 12],
    ],
  },
  {
    id: 'distrito-9',
    name: 'Distrito 9',
    author: 'Oficial',
    country: 'Ciudad',
    laps: 4,
    difficulty: 2,
    runoff: 'grass',
    tint: '#3a3f4b',
    blurb: 'Circuito urbano de ángulos cerrados. Frena pronto y sale limpio.',
    points: [
      [-190, 130, 12], [-60, 134, 12], [30, 74, 12], [160, 62, 11],
      [182, -20, 11], [96, -66, 11], [40, -140, 11], [-90, -150, 12],
      [-186, -96, 12], [-206, 20, 12],
    ],
  },
  {
    id: 'aerodromo',
    name: 'Aeródromo',
    author: 'Oficial',
    country: 'Llanura',
    laps: 3,
    difficulty: 2,
    runoff: 'grass',
    tint: '#5a6b3e',
    blurb: 'Rectas larguísimas: aquí manda la relación larga y poca carga aero.',
    points: [
      [-380, 70, 15], [-100, 74, 15], [200, 70, 15], [340, 34, 14],
      [356, -26, 13], [296, -74, 13], [160, -80, 14], [20, -74, 14],
      [-90, -108, 12], [-200, -82, 12], [-300, -44, 13], [-410, 6, 14],
    ],
  },
  {
    id: 'caracol',
    name: 'El Caracol',
    author: 'Oficial',
    country: 'Técnico',
    laps: 4,
    difficulty: 4,
    runoff: 'gravel',
    tint: '#7a3e4b',
    blurb: 'Todo curva y nada de descanso. El coche ágil gana al potente.',
    points: [
      [-216, 46, 11], [-146, 112, 11], [-40, 124, 11], [26, 72, 11],
      [14, -6, 11], [-74, -36, 11], [-150, 16, 11], [-100, 74, 11],
      [10, 136, 11], [124, 146, 11], [196, 100, 11], [206, 18, 11],
      [164, -56, 11], [70, -80, 11], [-24, -110, 11], [-124, -120, 11],
      [-206, -88, 11], [-252, -12, 11],
    ],
  },
];

export const OFFICIAL_BY_ID = Object.fromEntries(OFFICIAL_TRACKS.map((t) => [t.id, t]));
