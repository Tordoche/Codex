import { $, $$, el, clear, money, chipGroup } from './dom.js';
import { formatTime } from '../core/math.js';
import { drawTrackOutline } from '../render/minimap.js';
import { drawCarPreview } from '../render/renderer.js';
import { CARS, getCar, BODY_COLORS, WHEEL_COLORS, LIVERY_PATTERNS } from '../game/cars.js';
import {
  SETUP_DEFS, COMPOUNDS, UPGRADES, DEFAULT_SETUP, computeStats, upgradeCost, toKmh,
} from '../game/setup.js';
import { newCarState } from '../core/storage.js';

/* ------------------------------------------------------------------ tracks */

export function renderTrackList(app, container, tracks, opts = {}) {
  clear(container);
  if (!tracks.length) {
    container.append(el('p', { class: 'hint', text: opts.emptyText || 'Todavía no hay circuitos aquí.' }));
    return;
  }
  for (const track of tracks) {
    const canvas = el('canvas');
    const best = app.profile.bestLaps[track.id];
    const card = el('button', { class: 'track-card' }, [
      canvas,
      el('div', { class: 'info' }, [
        el('h3', { text: track.name }),
        el('p', { text: track.def.blurb || `Creado por ${track.author}` }),
        el('div', { class: 'track-meta' }, [
          el('span', { html: `<b>${Math.round(track.length)}</b> m` }),
          el('span', { html: `<b>${track.laps}</b> vueltas` }),
          track.def.difficulty
            ? el('span', { class: 'stars', text: '★'.repeat(track.def.difficulty) + '☆'.repeat(5 - track.def.difficulty) })
            : null,
          best ? el('span', { html: `récord <b>${formatTime(best.time)}</b>` }) : null,
        ]),
      ]),
    ]);
    card.addEventListener('click', () => opts.onPick(track));
    container.append(card);

    // Thumbnails need layout to have happened before they can size themselves.
    requestAnimationFrame(() => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      canvas.width = r.width * dpr;
      canvas.height = r.height * dpr;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#14171d';
      ctx.fillRect(0, 0, r.width, r.height);
      drawTrackOutline(ctx, track, r.width, r.height, { roadWidth: 8, pad: 8 });
    });
  }
}

/* ------------------------------------------------------------------ garage */

export class GarageScreen {
  constructor(app) {
    this.app = app;
    this.tab = 'cars';
    chipGroup($('#garage-tabs'), 'tab', (tab) => {
      this.tab = tab;
      $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
      this.renderTab();
    });
  }

  get carState() {
    const p = this.app.profile;
    return p.garage[p.currentCar];
  }

  get model() {
    return getCar(this.app.profile.currentCar);
  }

  render() {
    const model = this.model;
    const state = this.carState;
    const stats = computeStats(model, state);

    $('#car-name').textContent = model.name;
    $('#car-class').textContent = `${model.className} · ${model.drive.toUpperCase()} · ${Math.round(stats.mass)} kg · ${Math.round(toKmh(stats.topSpeed))} km/h`;
    $('#car-blurb').textContent = model.blurb;
    $('#garage-money').textContent = money(this.app.profile.money);

    const ratings = clear($('#car-ratings'));
    for (const [name, value] of Object.entries(stats.ratings)) {
      ratings.append(el('div', { class: 'rating' }, [
        el('span', { text: name }),
        el('div', { class: 'bar' }, [el('i', { style: { width: `${value}%` } })]),
        el('span', { text: String(value) }),
      ]));
    }

    requestAnimationFrame(() => drawCarPreview($('#car-preview'), stats, state.livery));
    this.renderTab();
  }

  renderTab() {
    ({ cars: () => this.renderCars(), setup: () => this.renderSetup(),
      upgrades: () => this.renderUpgrades(), livery: () => this.renderLivery() })[this.tab]();
  }

  renderCars() {
    const p = this.app.profile;
    const panel = clear($('#tab-cars'));
    for (const model of CARS) {
      const owned = !!p.garage[model.id];
      const selected = p.currentCar === model.id;
      const stats = computeStats(model, p.garage[model.id] || newCarState());
      const action = selected
        ? el('span', { class: 'muted', text: 'En uso' })
        : owned
          ? el('button', { class: 'btn small btn-primary', text: 'Usar' })
          : el('button', {
            class: 'btn small', text: money(model.price),
            disabled: p.money < model.price ? '' : null,
          });

      action.addEventListener?.('click', () => {
        if (!owned) {
          if (p.money < model.price) return;
          p.money -= model.price;
          p.garage[model.id] = newCarState();
          p.garage[model.id].livery = { ...model.defaultLivery };
        }
        p.currentCar = model.id;
        this.app.save();
        this.render();
      });

      panel.append(el('div', { class: `card${selected ? ' selected' : ''}` }, [
        el('div', { class: 'card-head' }, [
          el('h4', { text: model.name }),
          action,
        ]),
        el('p', { class: 'help', text: `${model.className} · ${Math.round(model.power / 735)} CV · ${Math.round(toKmh(stats.topSpeed))} km/h punta` }),
        el('p', { class: 'help', text: model.blurb }),
      ]));
    }
  }

  renderSetup() {
    const panel = clear($('#tab-setup'));
    const state = this.carState;

    for (const def of SETUP_DEFS) {
      const input = el('input', {
        type: 'range', min: '0', max: '1', step: '0.05',
        value: String(state.setup[def.key] ?? 0.5),
      });
      input.addEventListener('input', () => {
        state.setup[def.key] = parseFloat(input.value);
        this.app.save();
        this.render();
      });
      panel.append(el('div', { class: 'card slider-row' }, [
        el('label', { text: def.name }),
        input,
        el('div', { class: 'slider-ends' }, [
          el('span', { text: def.min }),
          el('span', { text: def.max }),
        ]),
        el('p', { class: 'help', text: def.help }),
      ]));
    }

    const chips = el('div', { class: 'chips' }, COMPOUNDS.map((c) =>
      el('button', {
        class: `chip${state.setup.compound === c.id ? ' active' : ''}`,
        text: c.name,
        onclick: () => { state.setup.compound = c.id; this.app.save(); this.render(); },
      })));
    panel.append(el('div', { class: 'card' }, [
      el('label', { style: { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '8px' }, text: 'Compuesto' }),
      chips,
      el('p', { class: 'help', text: 'El blando agarra más pero se degrada rápido; el duro aguanta carreras largas.' }),
    ]));

    panel.append(el('button', {
      class: 'btn big', text: 'Reglaje base',
      onclick: () => { state.setup = { ...DEFAULT_SETUP }; this.app.save(); this.render(); },
    }));
  }

  renderUpgrades() {
    const p = this.app.profile;
    const panel = clear($('#tab-upgrades'));
    const state = this.carState;

    for (const up of UPGRADES) {
      const level = state.upgrades[up.key] || 0;
      const cost = upgradeCost(up.key, level);
      const maxed = level >= up.maxLevel;
      const btn = el('button', {
        class: 'btn small btn-primary',
        text: maxed ? 'Máximo' : money(cost),
        disabled: maxed || p.money < cost ? '' : null,
        onclick: () => {
          if (maxed || p.money < cost) return;
          p.money -= cost;
          state.upgrades[up.key] = level + 1;
          this.app.save();
          this.render();
        },
      });
      panel.append(el('div', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('h4', { text: up.name }),
          el('div', { class: 'level-dots' }, Array.from({ length: up.maxLevel }, (_, i) =>
            el('i', { class: i < level ? 'on' : '' }))),
          btn,
        ]),
        el('p', { class: 'help', text: up.help }),
      ]));
    }
  }

  renderLivery() {
    const panel = clear($('#tab-livery'));
    const livery = this.carState.livery;

    const swatchRow = (title, colors, key) => el('div', { class: 'card' }, [
      el('label', { style: { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '8px' }, text: title }),
      el('div', { class: 'swatches' }, colors.map((c) =>
        el('button', {
          class: `swatch${livery[key] === c ? ' active' : ''}`,
          style: { background: c },
          onclick: () => { livery[key] = c; this.app.save(); this.render(); },
        }))),
    ]);

    panel.append(swatchRow('Color principal', BODY_COLORS, 'body'));
    panel.append(swatchRow('Color secundario', BODY_COLORS, 'accent'));
    panel.append(swatchRow('Llantas', WHEEL_COLORS, 'wheels'));
    panel.append(el('div', { class: 'card' }, [
      el('label', { style: { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '8px' }, text: 'Decoración' }),
      el('div', { class: 'chips' }, LIVERY_PATTERNS.map((pat) =>
        el('button', {
          class: `chip${livery.pattern === pat.id ? ' active' : ''}`,
          text: pat.name,
          onclick: () => { livery.pattern = pat.id; this.app.save(); this.render(); },
        }))),
    ]));
  }
}

/* ---------------------------------------------------------------- settings */

export function renderSettings(app) {
  const body = clear($('#settings-body'));
  const s = app.profile.settings;

  const nameInput = el('input', { class: 'name-input', value: app.profile.name, maxlength: '18' });
  nameInput.addEventListener('change', () => {
    app.profile.name = nameInput.value.trim() || 'Piloto';
    app.save();
  });
  body.append(el('div', { class: 'card' }, [
    el('label', { style: { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '8px' }, text: 'Nombre de piloto' }),
    nameInput,
  ]));

  const schemes = [
    ['buttons', 'Botones'],
    ['drag', 'Deslizar'],
    ['tilt', 'Inclinación'],
  ];
  body.append(el('div', { class: 'card' }, [
    el('label', { style: { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '8px' }, text: 'Dirección' }),
    el('div', { class: 'chips' }, schemes.map(([id, label]) =>
      el('button', {
        class: `chip${s.scheme === id ? ' active' : ''}`,
        text: label,
        onclick: () => { s.scheme = id; app.save(); renderSettings(app); },
      }))),
    el('p', { class: 'help', text: 'Deslizar: arrastra el dedo por la mitad izquierda. Inclinación: gira el móvil.' }),
  ]));

  const sens = el('input', { type: 'range', min: '0.5', max: '2', step: '0.1', value: String(s.sensitivity ?? 1) });
  sens.addEventListener('input', () => { s.sensitivity = parseFloat(sens.value); app.save(); });
  body.append(el('div', { class: 'card slider-row' }, [
    el('label', { text: 'Sensibilidad de dirección' }), sens,
  ]));

  const toggle = (key, label, help) => {
    const on = s[key] !== false;
    return el('div', { class: 'card' }, [
      el('div', { class: 'card-head' }, [
        el('h4', { text: label }),
        el('button', {
          class: `btn small${on ? ' btn-primary' : ''}`,
          text: on ? 'Sí' : 'No',
          onclick: () => { s[key] = !on; app.save(); renderSettings(app); },
        }),
      ]),
      help ? el('p', { class: 'help', text: help }) : null,
    ]);
  };
  body.append(toggle('cameraRotates', 'Cámara giratoria', 'La vista gira con el coche. Desactívala para una cámara fija.'));
  body.append(toggle('showRacingLine', 'Mostrar trazada', 'Dibuja la línea ideal sobre el asfalto.'));

  body.append(el('button', {
    class: 'btn big danger', text: 'Borrar progreso',
    style: { marginTop: '16px' },
    onclick: async () => {
      const ok = await app.confirm('Borrar progreso', '¿Seguro? Se pierden coches, dinero, récords y circuitos propios.');
      if (ok) app.resetAll();
    },
  }));
}
