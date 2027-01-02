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

/** What can be waited for by its number: what the screen says, with the distance to the next stop in miles or in metres, and the levers in percent */
const READINGS = ['speed', 'away', 'metres', 'power', 'brake', 'loco'];
/** The windows that the game must work in */
const SIZES = [[900, 600], [1200, 650], [1440, 800]];
const KINDS = [
  [/^press (\S+)$/i, ([key]) => ({ do: 'hold', key: keyOf(key), seconds: 0.08 })],
  [/^hold (\S+) ([\d.]+)$/i, ([key, s]) => ({ do: 'hold', key: keyOf(key), seconds: Number(s) })],
  [/^click "([^"]+)"$/i, ([text]) => ({ do: 'click', text })],
  [/^click (\d+),\s*(\d+)$/i, (at) => ({ do: 'click', at: at.map(Number) })],
  // The rows of the list in the main menu. It is moved to them if need be.
  [/^from "([^"]+)"$/i, ([name]) => ({ do: 'click', text: `Start at ${name}`, near: true })],
  [/^to "([^"]+)"$/i, ([name]) => ({ do: 'click', text: `Go to ${name}`, near: true })],
  [/^drag (\d+),\s*(\d+) to (\d+),\s*(\d+)$/i, ([a, b, c, d]) => ({ do: 'drag', from: [Number(a), Number(b)], to: [Number(c), Number(d)] })],
  [/^scroll (\d+),\s*(\d+) by (-?\d+)$/i, ([x, y, by]) => ({ do: 'scroll', at: [Number(x), Number(y)], by: Number(by) })],
  [/^wait ([\d.]+)$/i, ([s]) => ({ do: 'wait', seconds: Number(s) })],
  [/^until (\w+) ?([<>]) ?([\d.]+)$/i, ([what, sign, value]) => ({ do: 'until', what: what.toLowerCase(), sign, value: Number(value) })],
  [/^until (no )?"([^"]+)"$/i, ([no, text]) => ({ do: 'until', text, gone: !!no })],
  [/^look(?: ([\w-]+))?$/i, ([name]) => ({ do: 'look', name })],
  [/^sheet(?: ([\w-]+))?$/i, ([name]) => ({ do: 'sheet', name, sizes: SIZES })],
  [/^answer alerter$/i, () => ({ do: 'answer' })],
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
    throw new Error(`"${t}" is not understood. Try: press Z | hold W 3 | click "Start" | click 300,200 | from "Trenton" | to "Hamilton" | drag 600,300 to 400,300 | scroll 600,300 by 400 | wait 5 | until speed > 60 | until away < 1.5 | until metres < 11 | until "Doors open" | until no "Alerter" | look name | sheet name | text | answer alerter | size 900x600`);
  });
}

/** A distance as the screen writes it, in miles */
export function miles(text) {
  const m = /([\d.]+)\s*(mi|m)\b/.exec(text);
  return m ? Number(m[1]) / (m[2] === 'mi' ? 1 : 1609.344) : NaN;
}

/** What the screen says for a reading, as a number. Past the stop, its distance is less than nothing. */
export function reading(now, what) {
  if (what !== 'away' && what !== 'metres') return parseFloat(now[what]);
  const far = miles(now.away) * (/^past /.test(now.place) ? -1 : 1);
  return what === 'away' ? far : far * 1609.344;
}

/** Keeps what the game said during a call, each with when and where it came and how long it stayed. A number that counts down in it makes no new one. */
export class Heard {
  all = [];

  /** `messages` are all that stand there after so many seconds. What comes back after more than a second is said again, unless nobody looked meanwhile. */
  note(messages, at, where) {
    for (const text of messages) {
      const plain = text.replace(/[\d.:]+/g, '#');
      const same = this.all.findLast((m) => m.plain === plain);
      if (same && (same.last === this.now || at - same.last <= 1)) Object.assign(same, { last: at, now: text });
      else this.all.push({ plain, text, now: text, at, where, last: at });
    }
    this.now = at;
  }

  lines() {
    return this.all.map(({ text, now, at, where, last }) => `  ${at.toFixed(1)} s${where && `, ${where}`}: ${text}${now === text ? '' : ` … ${now}`} (${last === this.now ? 'still there' : `for ${Math.max(last - at, 0.1).toFixed(1)} s`})`);
  }
}
