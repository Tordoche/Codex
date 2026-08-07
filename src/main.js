import { $, $$, money, chipGroup, showModal } from './ui/dom.js';
import { Controls } from './core/input.js';
import { loadProfile, saveProfile, resetProfile } from './core/storage.js';
import { Track } from './game/track.js';
import { OFFICIAL_TRACKS } from './data/tracks.js';
import { RaceScreen } from './screens/race.js';
import { GarageScreen, renderTrackList, renderSettings } from './ui/screens.js';
import { EditorScreen, decodeTrack } from './editor/editor.js';

class App {
  constructor() {
    this.profile = loadProfile();
    this.controls = new Controls($('#controls'));
    this.trackCache = new Map();
    this.raceConfig = { mode: 'race', difficulty: 'normal', rivals: 5 };
    this.current = 'menu';

    this.race = new RaceScreen(this);
    this.garage = new GarageScreen(this);
    this.editor = new EditorScreen(this);

    this._bindNav();
    this._bindTrackSelect();
    this._bindCustomTracks();
    this.refreshMenu();
  }

  // ------------------------------------------------------------ navigation

  show(name) {
    if (name === 'race') this.controls.setEnabled(true);
    else this.controls.setEnabled(false);
    if (this.current === 'editor' && name !== 'editor') this.editor.stopRendering();

    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
    this.current = name;

    if (name === 'menu') this.refreshMenu();
    if (name === 'tracks') this.refreshTracks();
    if (name === 'garage') this.garage.render();
    if (name === 'settings') renderSettings(this);
    if (name === 'editor-list') this.refreshCustomTracks();
  }

  _bindNav() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-goto]');
      if (btn) this.show(btn.dataset.goto);
    });
    $('#btn-again').addEventListener('click', () => this.startRace(this.race.config));
    addEventListener('visibilitychange', () => {
      if (document.hidden && this.current === 'race' && !this.race.paused) this.race.setPaused(true);
    });
  }

  refreshMenu() {
    $('#menu-driver').textContent = this.profile.name;
    $('#menu-money').textContent = money(this.profile.money);
  }

  // ---------------------------------------------------------------- tracks

  /** Track objects are expensive to build, so they're cached by definition id. */
  getTrack(def) {
    const cached = this.trackCache.get(def.id);
    if (cached && cached.def === def) return cached;
    const track = new Track(def);
    this.trackCache.set(def.id, track);
    return track;
  }

  allTracks() {
    return [
      ...OFFICIAL_TRACKS.map((d) => this.getTrack(d)),
      ...this.profile.customTracks.map((d) => this.getTrack(d)),
    ];
  }

  _bindTrackSelect() {
    chipGroup($('#mode-chips'), 'mode', (mode) => { this.raceConfig.mode = mode; });
    chipGroup($('#difficulty-chips'), 'difficulty', (d) => { this.raceConfig.difficulty = d; });
  }

  refreshTracks() {
    $('#tracks-money').textContent = money(this.profile.money);
    renderTrackList(this, $('#track-list'), this.allTracks(), {
      onPick: (track) => this.startRace({
        track,
        mode: this.raceConfig.mode,
        difficulty: this.raceConfig.difficulty,
        rivals: this.raceConfig.mode === 'race' ? 5 : 0,
        laps: this.raceConfig.mode === 'timeattack' ? 3 : track.laps,
      }),
    });
  }

  startRace(config) {
    this.race.start(config);
  }

  // -------------------------------------------------------- custom tracks

  _bindCustomTracks() {
    $('#btn-new-track').addEventListener('click', () => this.editor.open(null));
    $('#btn-import-track').addEventListener('click', () => this.importTrack());
  }

  refreshCustomTracks() {
    const defs = this.profile.customTracks;
    renderTrackList(this, $('#custom-track-list'), defs.map((d) => this.getTrack(d)), {
      emptyText: 'Aún no has creado ningún circuito. Pulsa «+ Nuevo» para empezar.',
      onPick: (track) => this.editor.open(track.def),
    });
  }

  async importTrack() {
    const code = await showModal({
      title: 'Importar circuito',
      text: 'Pega aquí el código que te han pasado.',
      value: '',
      okLabel: 'Importar',
    });
    if (code === null || !String(code).trim()) return;
    try {
      const def = decodeTrack(String(code));
      this.profile.customTracks.push(def);
      this.save();
      this.refreshCustomTracks();
      this.alert('Importado', `«${def.name}» ya está en tus circuitos.`);
    } catch {
      this.alert('Código inválido', 'No he podido leer ese código. Comprueba que esté completo.');
    }
  }

  // ----------------------------------------------------------------- utils

  save() {
    if (!saveProfile(this.profile)) {
      this.alert('Sin espacio', 'No se ha podido guardar: el almacenamiento del navegador está lleno.');
    }
    this.refreshMenu();
  }

  resetAll() {
    this.profile = resetProfile();
    this.trackCache.clear();
    this.show('menu');
  }

  alert(title, text) {
    return showModal({ title, text, okLabel: 'Vale' });
  }

  async confirm(title, text) {
    const r = await showModal({ title, text, okLabel: 'Sí' });
    return r !== null;
  }
}

const app = new App();
window.app = app;   // handy for debugging from the console

// Racing screens want landscape; ask politely where the API exists.
if (screen.orientation?.lock) {
  document.addEventListener('click', function once() {
    screen.orientation.lock('landscape').catch(() => {});
    document.removeEventListener('click', once);
  }, { once: true });
}
