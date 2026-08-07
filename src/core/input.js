import { clamp } from './math.js';

/**
 * Driver input, normalised: steer -1..1 (left..right), throttle/brake 0..1.
 * Sources are merged so a phone with a keyboard still works.
 */
export function createInputState() {
  return { steer: 0, throttle: 0, brake: 0, handbrake: false, reset: false };
}

const KEY_MAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'throttle', KeyW: 'throttle',
  ArrowDown: 'brake', KeyS: 'brake',
  Space: 'handbrake',
  KeyR: 'reset',
};

export class Controls {
  /**
   * @param {HTMLElement} root element holding the on-screen control buttons
   */
  constructor(root) {
    this.root = root;
    this.state = createInputState();
    this.keys = new Set();
    this.buttons = new Map();     // action -> Set(pointerId)
    this.scheme = 'buttons';      // 'buttons' | 'drag' | 'tilt'
    this.sensitivity = 1;
    this.tilt = 0;
    this.dragSteer = 0;
    this._dragPointer = null;
    this._dragOrigin = 0;
    this._enabled = true;
    this._bind();
  }

  setScheme(scheme) {
    this.scheme = scheme;
    this.root.dataset.scheme = scheme;
    this.dragSteer = 0;
    this.buttons.clear();
    if (scheme === 'tilt') this._requestTilt();
  }

  setEnabled(on) {
    this._enabled = on;
    if (!on) {
      this.keys.clear();
      this.buttons.clear();
      this.dragSteer = 0;
    }
  }

  _bind() {
    addEventListener('keydown', (e) => {
      const a = KEY_MAP[e.code];
      if (!a) return;
      e.preventDefault();
      this.keys.add(a);
    });
    addEventListener('keyup', (e) => {
      const a = KEY_MAP[e.code];
      if (a) this.keys.delete(a);
    });
    addEventListener('blur', () => this.keys.clear());

    // On-screen buttons: [data-action] children of the control root.
    const press = (el, id) => {
      const action = el.dataset.action;
      if (!action) return;
      if (!this.buttons.has(action)) this.buttons.set(action, new Set());
      this.buttons.get(action).add(id);
      el.classList.add('pressed');
    };
    const release = (id) => {
      for (const [action, ids] of this.buttons) {
        if (ids.delete(id) && ids.size === 0) {
          const el = this.root.querySelector(`[data-action="${action}"]`);
          if (el) el.classList.remove('pressed');
        }
      }
    };

    this.root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) {
        el.setPointerCapture?.(e.pointerId);
        press(el, e.pointerId);
        e.preventDefault();
        return;
      }
      const zone = e.target.closest('[data-steer-zone]');
      if (zone && this.scheme === 'drag') {
        this._dragPointer = e.pointerId;
        this._dragOrigin = e.clientX;
        zone.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      }
    });

    this.root.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._dragPointer) return;
      const span = Math.max(60, this.root.clientWidth * 0.22) / this.sensitivity;
      this.dragSteer = clamp((e.clientX - this._dragOrigin) / span, -1, 1);
    });

    const up = (e) => {
      release(e.pointerId);
      if (e.pointerId === this._dragPointer) {
        this._dragPointer = null;
        this.dragSteer = 0;
      }
    };
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
    this.root.addEventListener('lostpointercapture', up);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _requestTilt() {
    const onOrientation = (e) => {
      // gamma is the left/right tilt in degrees when held in landscape.
      const raw = (e.gamma ?? 0);
      this.tilt = clamp(raw / (25 / this.sensitivity), -1, 1);
    };
    const DME = window.DeviceOrientationEvent;
    if (DME && typeof DME.requestPermission === 'function') {
      DME.requestPermission().then((r) => {
        if (r === 'granted') addEventListener('deviceorientation', onOrientation);
      }).catch(() => {});
    } else if (DME) {
      addEventListener('deviceorientation', onOrientation);
    }
  }

  _held(action) {
    return this.keys.has(action) || (this.buttons.get(action)?.size > 0);
  }

  /** Merges every source into the normalised input state. */
  sample() {
    const s = this.state;
    if (!this._enabled) {
      s.steer = s.throttle = s.brake = 0;
      s.handbrake = s.reset = false;
      return s;
    }

    let steer = 0;
    if (this._held('left')) steer -= 1;
    if (this._held('right')) steer += 1;
    if (steer === 0) {
      if (this.scheme === 'drag') steer = this.dragSteer;
      else if (this.scheme === 'tilt') steer = this.tilt;
    }

    s.steer = clamp(steer, -1, 1);
    s.throttle = this._held('throttle') ? 1 : 0;
    s.brake = this._held('brake') ? 1 : 0;
    s.handbrake = this._held('handbrake');
    s.reset = this._held('reset');
    return s;
  }
}
