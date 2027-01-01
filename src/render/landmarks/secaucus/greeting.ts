import type { Simulation } from '../../../sim/simulation';
import type { Board } from './board';
import { toLocal, type Tracks } from './site';

/** A train that runs through faster than this is not stopping, m/s */
const THROUGH = 22;

/**
 * What the departure boards do for the player. When their train comes to rest at a platform, the flaps turn
 * over to show it at the top, and the line of single flaps says something kind. `t` is seconds.
 */
export function greeter(board: Board, tracks: Tracks) {
  let [still, last, away] = [0, 0, 0];
  let state: 'idle' | 'here' | 'leaving' = 'idle';
  let rushed = false;
  return (t: number, sim?: Simulation) => {
    const dt = Math.min(Math.max(t - last, 0), 0.2);
    last = t;
    if (sim) {
      const { x, y } = sim.route.position(sim.train.front);
      const [u, v] = toLocal(x, y);
      const here = u > -66 && u < 305 && v > -3 && v < 32;
      const speed = Math.abs(sim.train.speed);
      still = here && speed < 0.05 ? still + dt : 0;
      away = here ? 0 : away + dt;
      if (state === 'idle' && still > 1.2) {
        state = 'here';
        const names = { '2': tracks.two, A: tracks.a, B: tracks.b, '3': tracks.three };
        const [track] = Object.entries(names).sort((a, b) => Math.abs(a[1](u).v - v) - Math.abs(b[1](u).v - v))[0];
        const end = sim.calls.at(-1);
        const due = sim.score?.arrivals[sim.calls.findIndex((c) => c.id === 'secaucus')];
        const late = due === undefined ? 0 : sim.time - due;
        const last = !sim.trip.open && end?.id === 'secaucus';
        board.welcome(last ? 'ENDS HERE' : (end?.name ?? 'YOUR TRAIN'), track, last ? 'ARRIVED' : 'ALL ABOARD', t);
        board.say(
          last ? 'YOU MADE IT. THANK YOU, ENGINEER'
            : due === undefined ? 'WELCOME TO SECAUCUS JUNCTION'
              : late > 60 ? 'WORTH THE WAIT. WELCOME!'
                : late < -45 ? 'EARLY! TIME FOR A DOUGHNUT'
                  : 'RIGHT ON TIME. NICELY DONE', t + 1.2);
      } else if (state === 'here' && speed > 1) {
        state = 'leaving';
        board.say('SAFE TRAVELS, ENGINEER', t);
      } else if (state === 'idle' && !rushed && speed > THROUGH && u > 60 && u < 240 && here) {
        rushed = true;
        board.flutter(t);
        board.say('NEXT TIME, STOP FOR A DOUGHNUT', t + 0.6);
      }
      if (away > 6) {
        if (state !== 'idle') board.depart(t);
        [state, rushed] = ['idle', false];
      }
    }
    return board.update(t);
  };
}
