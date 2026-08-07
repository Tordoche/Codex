/**
 * Fixed-timestep game loop with render interpolation.
 *
 * Physics always advances in identical `step` slices, so a replay fed the same
 * inputs produces the same race on any device — which is what makes ghosts and
 * (later) online reconciliation possible.
 */
export class GameLoop {
  /**
   * @param {(dt:number)=>void} update fixed-step simulation
   * @param {(alpha:number, dt:number)=>void} render alpha = blend to next state
   * @param {number} hz simulation frequency
   */
  constructor(update, render, hz = 120) {
    this.update = update;
    this.render = render;
    this.step = 1 / hz;
    this.accumulator = 0;
    this.lastTime = 0;
    this.running = false;
    this.timeScale = 1;
    this.fps = 0;
    this._frameHandle = 0;
    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this._frameHandle = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._frameHandle);
  }

  _tick(now) {
    if (!this.running) return;
    this._frameHandle = requestAnimationFrame(this._tick);

    let frameTime = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // A backgrounded tab can hand us a huge delta; never spiral trying to catch up.
    if (frameTime > 0.25) frameTime = 0.25;
    this.fps = this.fps * 0.9 + (1 / Math.max(frameTime, 1e-4)) * 0.1;

    this.accumulator += frameTime * this.timeScale;
    let steps = 0;
    while (this.accumulator >= this.step && steps < 8) {
      this.update(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    if (steps === 8) this.accumulator = 0;

    this.render(this.accumulator / this.step, frameTime);
  }
}
