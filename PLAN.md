# Plan de desarrollo — **Apex Rivals** (racer top-down móvil, estilo *Mini Racing Online*)

## 1. Visión

Juego de carreras **vista cenital 2D**, arcade con física creíble (derrapes, agarre,
inercia), pensado **primero para móvil** (táctil, sesiones de 1–3 minutos) con:

- Múltiples **circuitos** oficiales + **editor de circuitos** para la comunidad.
- **Reglajes sencillos** (5–6 sliders) que cambian de verdad el comportamiento del coche.
- Varios **modelos de coche** con caracteres distintos + **tuning** (mejoras mecánicas y estética).
- Progresión: dinero, desbloqueos, mejores vueltas, fantasmas y ranking.

## 2. Decisiones técnicas

| Decisión | Elección | Motivo |
|---|---|---|
| Plataforma | Web (HTML5 + Canvas 2D) mobile-first | Un solo código para Android/iOS/escritorio; empaquetable con Capacitor a app nativa sin reescribir |
| Lenguaje | JavaScript ES Modules, sin build step | Cero dependencias, arranca al instante, fácil de auditar y testear |
| Render | Canvas 2D + dibujo procedural | Suficiente para top-down, sin assets binarios; migrable a WebGL si hace falta |
| Física | Modelo de bicicleta con ángulos de deriva + círculo de fricción | Da derrape real y hace que los reglajes se noten |
| Bucle | Paso fijo 120 Hz + interpolación de render | Determinismo → fantasmas y repeticiones fiables, y base para el online |
| Persistencia | `localStorage` (perfil, coches, circuitos, tiempos) | Fase 1 offline; misma forma de datos que la futura API |
| Circuitos | JSON (spline de puntos de control + ancho + superficies) | Ligero, compartible por código/URL, editable |

## 3. Arquitectura

```
index.html          Shell de la app + pantallas
src/core/           math, bucle de juego, input táctil, almacenamiento, audio
src/game/           coches, reglajes, física del vehículo, circuito, carrera, IA, fantasma
src/render/         cámara, renderer del mundo, minimapa
src/ui/             menús, garaje, pantalla de reglajes, HUD, resultados
src/editor/         editor de circuitos
src/data/           circuitos oficiales
test/               tests headless (node --test) de física y geometría de circuito
```

Flujo: `main.js` monta un gestor de pantallas; la pantalla `race` crea
`Track` + `Vehicle`(s) + `Race` y los avanza con el bucle de paso fijo.

## 4. Modelo de conducción

Bicicleta de 2 ejes: se calculan los ángulos de deriva delantero/trasero, la fuerza
lateral de cada eje (curva tipo Pacejka simplificada, saturada por `μ·carga`), la
fuerza longitudinal (motor/freno) y el reparto se limita con **círculo de fricción**.
A baja velocidad se mezcla con dirección cinemática para evitar singularidades.

Consecuencias jugables: sobreviraje/subviraje reales, contravolante, pérdida de
agarre al salirse del asfalto, transferencia de peso al frenar.

## 5. Reglajes (setup) — 6 sliders, efecto directo en la física

| Reglaje | Rango | Efecto |
|---|---|---|
| Relación de cambio | Corta ↔ Larga | Aceleración vs. velocidad punta |
| Carga aerodinámica | Baja ↔ Alta | Agarre en curva vs. resistencia/punta |
| Dureza de suspensión | Blanda ↔ Dura | Respuesta/rotación vs. estabilidad |
| Reparto de frenada | Trasero ↔ Delantero | Bloqueo/trompo al frenar |
| Presión de neumáticos | Baja ↔ Alta | Agarre vs. rozamiento y temperatura |
| Compuesto | Blando/Medio/Duro | Pico de agarre vs. degradación |

Todo se resuelve en `setup.js`: `carModel + upgrades + setup → stats efectivas`
que consume `vehicle.js`. Un único sitio para balancear.

## 6. Coches y tuning

- **Modelos** con carácter propio: masa, potencia, reparto de pesos, agarre base,
  tracción (delantera/trasera/total). Ej.: utilitario ágil, muscle trasero,
  turismo AWD, prototipo.
- **Mejoras mecánicas** (nivel 0–5, cuestan dinero): motor, turbo, neumáticos,
  frenos, aligerado, transmisión. Cada nivel modifica los stats efectivos.
- **Estética**: color de carrocería, color secundario, patrón de librea, llantas.

## 7. Circuitos

- Formato JSON: `{ id, name, points:[[x,y,width]], closed, laps, surfaces }`.
- Del spline se derivan: bordes, pianos, línea de meta, **checkpoints** (vuelta
  válida sólo si se pasan en orden) y **trazada de referencia** para la IA.
- **Editor**: crear/mover/borrar puntos, ancho por tramo, probar en caliente,
  guardar en local, **exportar/importar por código** (JSON comprimido en base64).

## 8. Roadmap por fases

**Fase 1 — Núcleo jugable (esta entrega)**
Motor, física, circuito con checkpoints y cronometraje, controles táctiles,
HUD, IA rival, garaje con coches + reglajes + tuning, editor de circuitos,
fantasma de la mejor vuelta, guardado local, tests.

**Fase 2 — Contenido y progresión**
8–10 circuitos oficiales, campeonatos, economía balanceada, degradación de
neumáticos, meteorología (mojado), sonido, tutorial.

**Fase 3 — Online**
Backend (perfiles, ranking, circuitos de la comunidad con moderación y votos),
carreras asíncronas contra fantasmas, luego tiempo real (WebSocket autoritativo
con reconciliación; el determinismo de fase 1 lo hace viable).

**Fase 4 — Empaquetado**
Capacitor → Android/iOS, control por inclinación, vibración, logros, y pulido de
rendimiento (target 60 fps en gama media).

## 9. Criterios de calidad

- 60 fps en móvil de gama media; física a paso fijo independiente del framerate.
- Todo lo que afecta al rendimiento del coche vive en `setup.js` (balanceable).
- Tests headless de física y geometría para evitar regresiones.
