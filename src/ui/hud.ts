import type { Train } from '../sim/train';
import { MPH } from '../sim/units';

const distance = (m: number) => (m < 1000 ? `${Math.max(Math.round(m / 5) * 5, 0)} m` : `${(m / 1609.34).toFixed(1)} mi`);

export class Hud {
  private readonly out: Record<string, HTMLElement> = {};

  constructor(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-hud]').forEach((e) => { this.out[e.dataset.hud!] = e; });
  }

  private set(key: string, text: string) {
    const e = this.out[key];
    if (e.textContent !== text) e.textContent = text;
  }

  update(train: Train, fps: number) {
    const { route, controls: c, front, rear, speed } = train;
    const mph = Math.abs(speed) / MPH;
    const limit = route.limitOver(rear, front);
    this.set('speed', mph.toFixed(0));
    this.set('limit', String(limit));
    this.out.speed.classList.toggle('over', mph > limit + 1);

    const next = route.nextLimitChange(front);
    this.set('next', next ? `${next.mph} mph in ${distance(next.s - front)}` : 'no change ahead');

    const stopped = Math.abs(speed) < 0.01;
    const st = route.nextStation(front, stopped ? 30 : 0);
    const left = st ? st.mark - front : 0;
    if (!st) this.set('station', 'End of run');
    else if (stopped && Math.abs(left) < 30) {
      const off = Math.abs(left).toFixed(1);
      this.set('station', `At ${st.name}, ${off} m ${left >= 0 ? 'short of' : 'past'} the mark`);
    } else this.set('station', `${st.name} in ${distance(left)}`);

    this.set('grade', `${(route.grade((front + rear) / 2) * 100).toFixed(2)}%`);
    this.set('effort', `${Math.round(train.effort / 1000)} kN`);
    this.set('direction', c.reverser === 1 ? 'Forward' : 'Reverse');
    this.set('throttleValue', `${Math.round(c.throttle * 100)}%`);
    this.set('brakeValue', c.emergency ? 'EMERGENCY' : `${Math.round(c.brake * 100)}%`);
    this.out.throttleBar.style.width = `${c.throttle * 100}%`;
    this.out.brakeBar.style.width = `${c.emergency ? 100 : c.brake * 100}%`;
    this.set('fps', `${fps.toFixed(0)} fps`);
  }
}
