import { readdirSync, readFileSync } from 'node:fs';

/** Faults this close to each other are one place, m */
const TOGETHER = 30;
/** A score that changes by less is the same to the eye */
const LEAST = 2;

/**
 * What got better and worse between two lists of `npm run roads -- --json`, by place. Counts alone mislead: a repair can have
 * one and the same fault measured at more spots, or split it in two.
 */
export function changes(before, after) {
  const all = [before, after].flatMap((list, when) => list.flatMap((p) => p.faults.map((f) => ({ ...f, when }))));
  // Long faults reach from their middle, which is where they are worst.
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < TOGETHER + (a.kind === b.kind ? Math.min(Math.max(a.long, b.long) / 2, 60) : 0);
  const left = new Set(all.sort((a, b) => b.score - a.score));
  const places = [];
  for (const first of all) {
    if (!left.delete(first)) continue;
    // Around the worst one only, so that a row of faults along a street does not become one place as long as the street
    const own = [first, ...[...left].filter((f) => near(first, f))];
    for (const f of own) left.delete(f);
    places.push(own);
  }
  const worst = (list) => list.reduce((most, f) => Math.max(most, f.score), 0);
  const found = places.map((own) => {
    const kinds = [...new Set(own.map((f) => f.kind))].map((kind) => {
      const of = (when) => own.filter((f) => f.kind === kind && f.when === when).sort((a, b) => b.score - a.score || b.size - a.size);
      const [was, is] = [of(0), of(1)];
      // By how much of itself it grew or shrank, as sizes are in metres or slopes. For faults that no train sees, whose score is 0
      const grew = !was.length ? 1 : !is.length ? -1 : (is[0].size - was[0].size) / Math.max(is[0].size, was[0].size, 1e-9);
      const size = ([f]) => (f ? String(f.size) : 'none');
      return { change: worst(is) - worst(was), grew, says: `${kind} ${size(was) === size(is) ? size(is) : `${size(was)} -> ${size(is)}`}`, same: size(was) === size(is) && Math.abs(worst(is) - worst(was)) < LEAST };
    });
    const changed = kinds.filter((k) => !k.same);
    const [lead] = own;
    // Of two that changed as much, the one that got worse
    const most = (of) => changed.map(of).sort((a, b) => Math.abs(b) - Math.abs(a) || b - a)[0] ?? 0;
    return { ...lead, from: worst(own.filter((f) => !f.when)), to: worst(own.filter((f) => f.when)), what: changed.map((k) => k.says), most: most((k) => k.change), grew: most((k) => k.grew), seen: own.some((f) => f.seen > 0) };
  }).filter((p) => p.what.length);
  // By the place as a whole, where its worst fault is as it was by the one that changed most, and where no score tells by size
  const change = (p) => [p.to - p.from, p.most].find((v) => Math.abs(v) >= LEAST) ?? p.grew;
  return {
    better: found.filter((p) => change(p) <= 0).sort((a, b) => change(a) - change(b)),
    worse: found.filter((p) => change(p) > 0).sort((a, b) => change(b) - change(a)),
  };
}

/** Whether a test is about another region than this one, by the region or station that its name has in it. `networks` are all network.json. */
export function elsewhere(test, region, networks) {
  const names = (id) => [id, networks[id].name, ...networks[id].stations.map((s) => s.name)].filter(Boolean);
  const about = (id) => names(id).some((n) => test.toLowerCase().includes(n.toLowerCase()));
  return !about(region) && Object.keys(networks).some((id) => id !== region && about(id));
}

/** A pattern for the names of tests (`-t`) that leaves out those of other regions, of which a trial built nothing. A test that names no region runs. */
export function ownTests(region, networks) {
  const names = (ids) => ids.flatMap((id) => [id, networks[id].name]).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return `^(?:(?=.*(?:${names([region])}))|(?!.*(?:${names(Object.keys(networks).filter((id) => id !== region))})))`;
}

/** One of those places in two lines */
export const tell = (p) => `  ${p.from.toFixed(0).padStart(3)} -> ${p.to.toFixed(0).padStart(3)}  ${p.what.join(', ')}\n              north ${p.north}; south ${p.south} (${p.x}, ${p.y}), ${p.away} m away${p.seen ? '' : ', not seen from a train'}`;

/** Places to take pictures of: all that were named, and then the ones that changed most, where no other is close by, up to `most` in all. `named` are [text, x, y]. */
export function worthSeeing(named, better, worse, most = 6) {
  const out = [];
  const add = (text, x, y) => { if (!out.some((o) => Math.hypot(o.x - x, o.y - y) < 60)) out.push({ text, x, y }); };
  for (const [text, x, y] of named) out.push({ text, x, y });
  // What got worse first, as nobody was sent there
  for (let i = 0; i < Math.max(better.length, worse.length); i++) for (const list of [worse, better]) if (list[i] && out.length < most) add(`${list[i].x},${list[i].y}`, list[i].x, list[i].y);
  return out;
}

/** Kinds of which there are more spots than tests/roads-known.json allows, each with both numbers */
export const rises = (spots, known = {}) => Object.entries(spots).filter(([kind, n]) => n > (known[kind] ?? 0)).map(([kind, n]) => ({ kind, known: known[kind] ?? 0, now: n }));

/** Whether gaps between chunks, as tests/terrain.test.ts says them, are all where the `squares` of a trial meet the older build. A chunk is half as wide as a square. */
export function atEdge(says, squares) {
  const built = (key) => { const [a, b] = key.split('_').map(Number); return squares.some(([x, y]) => x === Math.floor(a / 2) && y === Math.floor(b / 2)); };
  const gaps = [...says.matchAll(/between (-?\d+_-?\d+) and (-?\d+_-?\d+) at/g)];
  // A list that was cut off may hide one that is none of these.
  return gaps.length > 0 && !says.includes('…') && gaps.every(([, a, b]) => built(a) !== built(b));
}

/** The tests that look at the built land, so that a new one is part of a trial by itself: all that read the squares of a region (`readRegion`), and one that only needs its tracks.
 *  Those of the roads are left to `npm run roads`, which a trial runs anyway. */
export const builtTests = (folder = 'tests') => readdirSync(folder).filter((f) => f.endsWith('.test.ts') && (f === 'track-ends.test.ts' || /from '\.\/world'/.test(readFileSync(`${folder}/${f}`, 'utf8')))).map((f) => `tests/${f}`);
