import type { Platform, PlatformRoof } from '../route-file';

/** Thickness of a roof over a platform, and how much higher its one side or its edges are for each metre of its width, m */
export const [ROOF, PITCH] = [0.1, 0.11];

/** How much higher the underside of a roof is at its left edge, in the middle and at its right edge than at its lowest, m */
export function roofProfile(wide: number, form: PlatformRoof['form']): [number, number, number] {
  const rise = Math.min(wide * PITCH * (form === 1 ? 1.8 : 1), 0.9);
  return ([[0, 0, 0], [0, rise, 0], [rise, 0, rise], [0, rise / 2, rise]] as const)[form].slice() as [number, number, number];
}

/** The pieces of all roofs over platforms as solids, with the line down the middle of each and half its width: for the cameras */
export const roofPieces = (platforms: Pick<Platform, 'roofs'>[]) => platforms.flatMap((p) => p.roofs ?? []).flatMap(({ s, form }) => s.slice(1).map((b, i) => {
  const a = s[i];
  const wide = Math.hypot(a[0] - a[2], a[1] - a[3]);
  return {
    p: [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]] as [number, number][],
    z: Math.min(a[4], b[4]) - 0.3, top: Math.max(a[4], b[4]) + Math.max(...roofProfile(wide, form)) + ROOF,
    from: [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2] as [number, number], to: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as [number, number], half: wide / 2,
  };
}));
