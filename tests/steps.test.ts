import { expect, it } from 'vitest';
import { stepwise } from '../src/render/geometry';
import { random } from '../src/render/textures';

/** Takes steps until it is done, or as many as given: how many there were, and the result. */
function run<T>(g: Generator<undefined, T>, most = Infinity) {
  for (let steps = 0; steps < most; steps++) {
    const { done, value } = g.next();
    if (done) return { steps, value };
  }
  return { steps: most };
}

it('makes what several parts share once, and goes on where a part that was taken away stopped', () => {
  const drawn: number[] = [];
  const shared = stepwise(function* () {
    for (let i = 0; i < 5; i++) { drawn.push(i); yield; }
    return { name: 'kit' };
  });
  expect(run(shared(), 2)).toEqual({ steps: 2 });
  const second = run(shared());
  expect(second).toEqual({ steps: 3, value: { name: 'kit' } });
  expect(run(shared())).toEqual({ steps: 0, value: second.value });
  expect(run(shared()).value).toBe(second.value);
  expect(drawn).toEqual([0, 1, 2, 3, 4]);
});

it('begins again after an error', () => {
  let tries = 0;
  const shared = stepwise(function* () {
    yield;
    if (++tries === 1) throw new Error('no canvas');
    return tries;
  });
  expect(() => run(shared())).toThrow('no canvas');
  expect(run(shared()).value).toBe(2);
});

it('draws with the same random numbers as the plain formula', () => {
  for (const start of [1, 7, 1935, 2147483646]) {
    const r = random(start);
    let seed = start;
    for (let i = 0; i < 20_000; i++) {
      seed = (seed * 48271) % 2147483647;
      if (r() !== seed / 2147483647) throw new Error(`differs at ${i} from ${start}`);
    }
  }
});
