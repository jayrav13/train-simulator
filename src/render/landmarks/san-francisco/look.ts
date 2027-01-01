import * as THREE from 'three';
import * as paint from './paint';
import { sheet } from './sheet';

/** Colours of things without a picture. The steel of the roofs is a pale green, the frames are yellow and the doors red. */
export const HUE = {
  green: 0x9db8a6, greenDark: 0x7d9a89, yellow: 0xd8ae2f, red: 0xb3332b, buffer: 0x7a2a24, rust: 0x5f3a2c,
  concrete: 0xa7a59c, pale: 0xcfcdc4, dark: 0x4a4944, gravel: 0x77736c, zinc: 0xa9adae, black: 0x1b1c1f, white: 0xe8e6de,
  beige: 0xd2c3a2, fascia: 0x4b453d, tar: 0x6e6b64, sheet: 0x9aa3a6, cream: 0xd9d4c2, cart: 0xc23a2e, step: 0xe2b822,
  blue: 0x2f62a6, binGreen: 0x3f7d4f, cabinet: 0x9a9d9b, steel: 0xb9bcbc, wood: 0x6c5a44, glassDark: 0x26323a,
};

const PICTURES = { paving: paint.paving, strip: paint.strip, ribs: paint.ribs, glass: paint.glass, flats: paint.flats, sheet };

/** Every material of the station, made in steps, a picture at each. Made once for each world, and freed with it. */
export function* lookOf() {
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true, ...o });
  return {
    /** Paint, steel and all that has a colour and no picture */
    plain: matt({ roughness: 0.7 }),
    paving: matt({ map: map.paving }),
    strip: matt({ map: map.strip, roughness: 0.8 }),
    ribs: matt({ map: map.ribs, roughness: 0.6, metalness: 0.15 }),
    glass: matt({ map: map.glass, roughness: 0.25, metalness: 0.2, emissiveMap: map.glass, emissive: 0xffffff, emissiveIntensity: 0.08 }),
    flats: matt({ map: map.flats, roughness: 0.6 }),
    /** Boards and plates. A little light of their own, as most hang in the shade of a roof */
    sheet: matt({ map: map.sheet, emissiveMap: map.sheet, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.55, alphaTest: 0.5 }),
    /** Amber boards, tube lamps and the red lamps on the cabinets */
    lit: new THREE.MeshBasicMaterial({ map: map.sheet, vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7) }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
