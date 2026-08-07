# Apex Rivals

Juego de carreras **cenital (top-down) para móvil**, en la línea de *Mini Racing
Online*: circuitos variados, editor para crear los tuyos, reglajes que se notan
al volante y coches que se pueden mejorar y personalizar.

Web pura (HTML5 + Canvas 2D + módulos ES). **Sin dependencias y sin compilación**:
se abre y funciona.

## Probarlo

```bash
npm start          # sirve en http://localhost:8080
npm test           # 26 tests de física, geometría, IA y reglas de carrera
npm run build      # empaqueta todo en un único HTML dentro de dist/
```

Cualquier servidor estático vale (los módulos ES no funcionan con `file://`).
Si tu móvil está en la misma wifi que el ordenador, entra desde él a
`http://<ip-del-ordenador>:8080`.

### En el móvil, sin servidor

`npm run build` genera **`dist/apex-rivals.html`**: un único fichero con el
juego entero dentro (nada de red, nada de dependencias). Pásatelo al teléfono
por AirDrop, correo o iCloud Drive y ábrelo; funciona también sin cobertura.
También sirve para colgarlo en cualquier hosting estático o en GitHub Pages.

El fichero hermano `dist/apex-rivals.embed.html` es el mismo juego sin
`<html>`/`<head>`, para incrustarlo en una página que ya tenga los suyos.

## Cómo se juega

Mejor **en horizontal**: la vista es más ancha y los mandos quedan bajo los
pulgares. En vertical también se juega, con los botones repartidos abajo.

- **Táctil**: acelerador y freno a la derecha, dirección a la izquierda. En
  *Ajustes* puedes cambiar a dirección por **deslizamiento** (arrastras el dedo
  por la mitad izquierda) o por **inclinación** del móvil.
- **Teclado** (escritorio): flechas o WASD, `Espacio` freno de mano, `R` para
  reposicionarte.

Modos: **Carrera** contra cinco rivales con IA, y **Contrarreloj** contra el
fantasma de tu mejor vuelta.

## Qué hay hecho

| Área | Estado |
|---|---|
| Física | Modelo de bicicleta con ángulos de deriva, transferencia de masa, carga aerodinámica y círculo de fricción por eje |
| Circuitos | 5 oficiales + editor propio, con checkpoints, pianos y trazada calculada |
| Coches | 5 modelos (FWD/RWD/AWD) con carácter propio |
| Reglajes | 5 sliders + compuesto de neumático, todos con efecto real |
| Tuning | 6 mejoras de nivel 0–5 y personalización estética |
| IA | Perfil de velocidad precalculado, control de tracción y recuperación tras salidas |
| Progresión | Dinero, récords por circuito, fantasmas, guardado local |

El plan completo y el reparto por fases está en [PLAN.md](PLAN.md).

## Estructura

```
index.html          Pantallas de la app
src/core/           matemáticas, bucle de paso fijo, entrada táctil, guardado
src/game/           coches, reglajes, física, circuito, carrera, IA, fantasma
src/render/         cámara, renderer del mundo, minimapa
src/ui/             menús, garaje, HUD
src/editor/         editor de circuitos y códigos para compartir
src/data/           circuitos oficiales
test/               tests headless (node --test)
```

Dos decisiones que conviene conocer antes de tocar el código:

- **Todo lo que afecta al rendimiento del coche vive en `src/game/setup.js`.**
  `modelo + mejoras + reglaje → parámetros de física`. Para balancear el juego
  no hace falta tocar nada más.
- **La simulación avanza a paso fijo (120 Hz)** con interpolación al dibujar.
  Eso hace que una repetición sea idéntica en cualquier dispositivo, que es lo
  que permite los fantasmas y, más adelante, el juego en red.

## Compartir circuitos

El editor genera un código (`AR1:...`) con el trazado completo. Quien lo pegue
en *Circuitos → Importar código* lo tendrá disponible como uno más. Es la base
sobre la que se montará el catálogo online de la comunidad.
