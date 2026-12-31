import type { Train } from '../sim/train';
import { clamp } from '../sim/units';

/** Keys that still work while a page is open. In the menu, those of its own buttons. */
const OWN: Record<string, string[]> = { info: ['KeyI'], career: ['KeyC'], menu: ['KeyL', 'KeyN', 'KeyC', 'KeyO', 'KeyI', 'KeyH'] };

/** Keys that move the levers or the train. Pressing one takes over from the autopilot. */
const DRIVING = ['KeyW', 'KeyS', 'KeyD', 'KeyA', 'KeyE', 'KeyQ', 'KeyX', 'Space'];

/** Held keys move the levers; pressed keys trigger actions, by where a key is or else by what it writes. */
export class Keyboard {
  private readonly held = new Set<string>();

  /** The train being driven; changes with each trip. */
  train: Train | null = null;

  constructor(actions: Record<string, () => void>, takeOver: () => void) {
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyM' || e.code === 'KeyK') {
        if (!e.repeat) actions[e.code]?.();
        return;
      }
      // While a page is open, only its own keys work; the rest scroll or type as normal.
      // Career can be open over the main menu, which comes before it.
      const page = [...document.querySelectorAll('dialog[open]')].at(-1);
      if (page) {
        if (OWN[page.id]?.includes(e.code) && !e.repeat) actions[e.code]?.();
        return;
      }
      // Or the browser would close the menu with the same press that opens it.
      if (e.code === 'Escape') e.preventDefault();
      this.held.add(e.code);
      const { train } = this;
      if (e.repeat || !train) return;
      const c = train.controls;
      if (DRIVING.includes(e.code)) takeOver();
      if (e.code === 'Space') {
        e.preventDefault();
        if (!c.emergency) Object.assign(c, { emergency: true, throttle: 0 });
        else if (Math.abs(train.speed) < 0.01) Object.assign(c, { emergency: false, brake: 1 });
      }
      // Signs such as + are on different keys from one keyboard to the next.
      (actions[e.code] ?? actions[e.key])?.();
    });
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      // While Command is down, macOS does not tell when other keys are let go.
      if (e.key === 'Meta') this.held.clear();
    });
    document.addEventListener('visibilitychange', () => this.held.clear());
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
