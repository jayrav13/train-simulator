import * as THREE from 'three';
import { fading } from '../../wires';
import * as paint from './paint';
import { sheet } from './sheet';

/** Colours of things without a picture */
export const HUE = {
  rust: 0x6b4032, rustDark: 0x523227, rustNew: 0x74483a, roofing: 0x77706a, black: 0x1f2124, dark: 0x35332f, zinc: 0x989d9b, pale: 0xcfc9ba, yellow: 0xd49a1c, white: 0xd6d3c8,
  blue: 0x2c4a73, brown: 0x6b3b2c, wood: 0x7a5f44, teal: 0x2f5560, terracotta: 0xc7a48c, insulator: 0x8e9795, lampGrey: 0xa4a9a8, signal: 0xa63a25, ochre: 0x9c8352, ochreDark: 0x80693f, trim: 0x66564c,
};

const PICTURES = { paving: paint.paving, domes: paint.domes, deck: paint.deck, brick: paint.brick, tiles: paint.tiles, panel: paint.panel, tank: paint.tank, sheet };

/** Every material of the station, a picture at each step. Made once for each world, and freed with it. */
export function* lookOf() {
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true, ...o });
  return {
    plain: matt({ roughness: 0.68 }),
    /** What hangs on wires, and fades with them close to the camera */
    glaze: fading(matt({ roughness: 0.68 })),
    paving: matt({ map: map.paving }),
    domes: matt({ map: map.domes, roughness: 0.8 }),
    deck: matt({ map: map.deck, roughness: 0.75 }),
    brick: matt({ map: map.brick }),
    tiles: matt({ map: map.tiles }),
    panel: matt({ map: map.panel }),
    tank: matt({ map: map.tank, roughness: 0.8 }),
    /** Boards, windows and painted words */
    sheet: matt({ map: map.sheet, emissiveMap: map.sheet, emissive: 0xffffff, emissiveIntensity: 0.06, roughness: 0.55, alphaTest: 0.5 }),
    lit: new THREE.MeshBasicMaterial({ map: map.sheet, vertexColors: true, color: new THREE.Color(1.5, 1.5, 1.5) }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fa3a6, transparent: true, opacity: 0.22, roughness: 0.15, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
