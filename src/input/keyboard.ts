import type { Train } from '../sim/train';
import { clamp } from '../sim/units';

/** Held keys move the levers; pressed keys trigger actions. */
export class Keyboard {
  private readonly held = new Set<string>();

  /** The train being driven; changes with each trip. */
  train: Train | null = null;

  constructor(actions: Record<string, () => void>) {
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyM' || e.code === 'KeyK') {
        if (!e.repeat) actions[e.code]?.();
        return;
      }
      // While a page is open, only its own key works; the rest scroll or type as normal.
      if (document.querySelector('dialog[open]')) {
        const own = document.querySelector('#info[open]') ? 'KeyI' : document.querySelector('#career[open]') ? 'KeyC' : null;
        if (e.code === own && !e.repeat) actions[own]?.();
        return;
      }
      this.held.add(e.code);
      const { train } = this;
      if (e.repeat || !train) return;
      const c = train.controls;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!c.emergency) Object.assign(c, { emergency: true, throttle: 0 });
        else if (Math.abs(train.speed) < 0.01) Object.assign(c, { emergency: false, brake: 1 });
      }
      actions[e.code]?.();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
  }

  holding(code: string) { return this.held.has(code); }

  update(dt: number) {
    if (!this.train) return;
    const c = this.train.controls;
    const axis = (more: string, less: string) => Number(this.held.has(more)) - Number(this.held.has(less));
    c.throttle = clamp(c.throttle + axis('KeyW', 'KeyS') * 0.5 * dt, 0, 1);
    c.brake = clamp(c.brake + axis('KeyD', 'KeyA') * 0.5 * dt, 0, 1);
    c.independent = clamp(c.independent + axis('KeyE', 'KeyQ') * 0.5 * dt, 0, 1);
    c.sand = this.held.has('KeyX');
    if (c.brake > 0 || c.emergency) c.throttle = 0;
  }
}
