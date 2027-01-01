// What a player can do, in words: "hold W 3; until speed > 60; look". Used by play.mjs.

const NAMED = { space: ['Space', ' ', 32], esc: ['Escape', 'Escape', 27], escape: ['Escape', 'Escape', 27], enter: ['Enter', 'Enter', 13], tab: ['Tab', 'Tab', 9], '+': ['Equal', '+', 187], '-': ['Minus', '-', 189],
  up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40], left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39] };

/** A key as the browser wants it */
export function keyOf(name) {
  const [code, key, number] = NAMED[name.toLowerCase()] ?? (/^[a-z]$/i.test(name) ? [`Key${name.toUpperCase()}`, name.toLowerCase(), name.toUpperCase().charCodeAt(0)] : /^\d$/.test(name) ? [`Digit${name}`, name, name.charCodeAt(0)] : []);
  if (!code) throw new Error(`"${name}" is no key: letters, digits, + and -, Space, Esc, Enter, Tab, or up, down, left, right`);
  const text = key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
  return { code, key, windowsVirtualKeyCode: number, ...(text && { text }) };
}

/** What can be waited for by its number: what the screen says, with `away` in miles to the next stop and the levers in percent */
const READINGS = ['speed', 'away', 'power', 'brake', 'loco'];
const KINDS = [
  [/^press (\S+)$/i, ([key]) => ({ do: 'hold', key: keyOf(key), seconds: 0.08 })],
  [/^hold (\S+) ([\d.]+)$/i, ([key, s]) => ({ do: 'hold', key: keyOf(key), seconds: Number(s) })],
  [/^click "([^"]+)"$/i, ([text]) => ({ do: 'click', text })],
  [/^click (\d+),\s*(\d+)$/i, (at) => ({ do: 'click', at: at.map(Number) })],
  [/^drag (\d+),\s*(\d+) to (\d+),\s*(\d+)$/i, ([a, b, c, d]) => ({ do: 'drag', from: [Number(a), Number(b)], to: [Number(c), Number(d)] })],
  [/^scroll (\d+),\s*(\d+) by (-?\d+)$/i, ([x, y, by]) => ({ do: 'scroll', at: [Number(x), Number(y)], by: Number(by) })],
  [/^wait ([\d.]+)$/i, ([s]) => ({ do: 'wait', seconds: Number(s) })],
  [/^until (\w+) ?([<>]) ?([\d.]+)$/i, ([what, sign, value]) => ({ do: 'until', what: what.toLowerCase(), sign, value: Number(value) })],
  [/^until (no )?"([^"]+)"$/i, ([no, text]) => ({ do: 'until', text, gone: !!no })],
  [/^look(?: ([\w-]+))?$/i, ([name]) => ({ do: 'look', name })],
  [/^text$/i, () => ({ do: 'text' })],
  [/^size (\d+)x(\d+)$/i, (size) => ({ do: 'size', size: size.map(Number) })],
];

/** Reads steps, parted by semicolons or lines. All of them are understood before the first is done. */
export function steps(text) {
  return (text.match(/(?:"[^"]*"|[^;\n"])+/g) ?? []).map((t) => t.trim()).filter(Boolean).map((t) => {
    for (const [form, make] of KINDS) {
      const m = form.exec(t);
      if (!m) continue;
      const step = { ...make(m.slice(1)), said: t };
      if (step.what && !READINGS.includes(step.what)) throw new Error(`"${t}": only ${READINGS.join(', ')} can be waited for, or a text in quotes`);
      return step;
    }
    throw new Error(`"${t}" is not understood. Try: press Z | hold W 3 | click "Start" | click 300,200 | drag 600,300 to 400,300 | scroll 600,300 by 400 | wait 5 | until speed > 60 | until away < 1.5 | until "Doors open" | until no "Alerter" | look name | text | size 900x600`);
  });
}

/** A distance as the screen writes it, in miles */
export function miles(text) {
  const m = /([\d.]+)\s*(mi|m)\b/.exec(text);
  return m ? Number(m[1]) / (m[2] === 'mi' ? 1 : 1609.344) : NaN;
}
