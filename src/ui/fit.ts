/**
 * What does not fit on the screen while driving, in the menu, in Career or where a trip is chosen: panels that overlap or leave the
 * window, and text that is cut off. For checks in development builds, where it is `sim.fit()`.
 */
export function misfits(): string[] {
  const found = new Set<string>();
  const seen = (e: Element) => {
    const { width, height } = e.getBoundingClientRect();
    return width > 0 && height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const name = (e: Element) => e.id || (e as HTMLElement).dataset.hud || (e as HTMLElement).dataset.signal || e.className || e.tagName;
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(seen);

  const boxes = all('#trip, #corner > *, #line-map, #desk, #details, #help, .alerts > *, #bottom > button, #bottom .row > button, .lamps .on').map((e) => ({ e, r: e.getBoundingClientRect() }));
  boxes.forEach(({ e, r }, i) => {
    if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.add(`${name(e)} leaves the window`);
    for (const { e: other, r: q } of boxes.slice(i + 1)) {
      if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) found.add(`${name(e)} overlaps ${name(other)}`);
    }
  });
  for (const part of all('.levers > *, .pace, #signal, #details, #trip, .score, #menu-button, #line-map, .alerts > *, #menu')) {
    const q = part.getBoundingClientRect();
    for (const e of part.querySelectorAll<HTMLElement>(':not(svg *)')) {
      if (!seen(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) found.add(`${name(e)} sticks out of ${name(part)}`);
    }
  }
  // On the map in Career, no name may cover another one.
  const stops = all('#career .stop').map((e) => ({ e, r: e.getBoundingClientRect() }));
  stops.forEach(({ e, r }, i) => {
    if (e.classList.contains('spot')) found.add(`${e.title} has no room for its name`);
    for (const { e: other, r: q } of stops.slice(i + 1)) if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) found.add(`${e.title} overlaps ${other.title}`);
  });
  for (const e of all('#career, #career header *, #career-map, #career footer *, #career .side')) {
    const { left, right, top, bottom } = e.getBoundingClientRect();
    if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) found.add(`${name(e)} leaves the window`);
  }
  // It would scroll, but it should not have to.
  for (const part of all('#menu, #menu button, #menu label, #trips, #trips button, #trips label, #line-map button, #career header, #career-map, #career button, #career footer')) {
    if (part.scrollHeight > part.clientHeight + 1 || part.scrollWidth > part.clientWidth + 1) found.add(`${name(part)} is cut off or scrolls`);
  }
  return [...found];
}
