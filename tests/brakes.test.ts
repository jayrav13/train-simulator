import { describe, expect, it } from 'vitest';
import { AirBrakes } from '../src/sim/brakes';
import { AIR } from '../src/sim/config';

const DT = 1 / 480;
const N = 8;

function released() {
  const b = new AirBrakes(N);
  b.equalizing = AIR.pipe;
  b.pipe.fill(AIR.pipe);
  b.cylinder.fill(0);
  return b;
}
const run = (b: AirBrakes, seconds: number, brake: number, emergency = false, independent = 0) => {
  for (let i = 0; i < seconds / DT; i++) b.step(DT, { brake, emergency, independent }, 0);
};
/** Seconds until each vehicle's cylinder reaches a pressure. */
function arrival(emergency: boolean, psi = 5) {
  const b = released();
  const at = Array(N).fill(Infinity);
  for (let i = 1; i < 20 / DT; i++) {
    b.step(DT, { brake: 1, emergency, independent: 0 }, 0);
    b.cylinder.forEach((p, k) => { if (p >= psi) at[k] = Math.min(at[k], i * DT); });
  }
  return at;
}

describe('air brakes', () => {
  it('reach the last car later than the first, and faster in emergency', () => {
    const service = arrival(false);
    const emergency = arrival(true);
    for (let i = 1; i < N; i++) expect(service[i]).toBeGreaterThan(service[i - 1]);
    expect(service[N - 1] - service[0]).toBeLessThan(3);
    expect(emergency[N - 1]).toBeLessThan(service[N - 1]);
    expect(emergency[N - 1] - emergency[0]).toBeLessThan(service[N - 1] - service[0]);
  });

  it('do not go into emergency from a full service application', () => {
    const b = released();
    for (let i = 0; i < 20 / DT; i++) {
      b.step(DT, { brake: 1, emergency: false, independent: 0 }, 0);
      expect(b.venting.some(Boolean)).toBe(false);
    }
    expect(Math.min(...b.pipe)).toBeCloseTo(AIR.pipe - AIR.fullReduction, 0);
    expect(Math.min(...b.cylinder)).toBeGreaterThan(AIR.fullCylinder - 1);
  });

  it('apply and release in steps', () => {
    const b = released();
    const levels = [0.3, 0.8, 0.4, 0].map((h) => { run(b, 25, h); return b.cylinder[N - 1]; });
    expect(levels[1]).toBeGreaterThan(levels[0] + 10);
    expect(levels[2]).toBeLessThan(levels[1] - 10);
    expect(levels[2]).toBeGreaterThan(5);
    expect(levels[3]).toBe(0);
  });

  it('dump the pipe in emergency and take time to recharge', () => {
    const b = released();
    run(b, 6, 1, true);
    expect(Math.max(...b.pipe)).toBeLessThan(5);
    expect(Math.min(...b.cylinder)).toBeGreaterThan(AIR.emergencyCylinder - 1);
    run(b, 4, 0);
    expect(b.cylinder[N - 1]).toBeGreaterThan(20);
    run(b, 50, 0);
    expect(Math.max(...b.cylinder)).toBe(0);
    expect(b.pipe[N - 1]).toBeGreaterThan(AIR.pipe - 2);
  });

  it('use main reservoir air, which the compressor restores', () => {
    const b = released();
    let low = b.main;
    for (let k = 0; k < 6; k++) {
      run(b, 8, 1);
      run(b, 8, 0);
      low = Math.min(low, b.main);
    }
    expect(low).toBeLessThan(AIR.mainMax - 5);
    run(b, 90, 0);
    expect(b.main).toBeGreaterThan(AIR.mainMin);
  });

  it('let the independent brake hold the locomotive alone', () => {
    const b = released();
    run(b, 10, 0, false, 1);
    expect(b.cylinder[0]).toBeGreaterThan(AIR.fullCylinder - 1);
    expect(b.cylinder[1]).toBe(0);
  });
});
