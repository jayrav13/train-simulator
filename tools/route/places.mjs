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
