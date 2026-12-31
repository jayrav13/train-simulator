import * as THREE from 'three';
import { chainLink } from '../../textures';
import * as paint from './paint';
import { sheet } from './sheet';

/** Colours of things without a picture. The steel of the station is a dark red-brown, everything of wood is white. */
export const HUE = {
  post: 0x51262a, band: 0x7a4246, white: 0xe6e3da, black: 0x1b1c1f, concrete: 0xa9a398, cap: 0xb4ada0, dark: 0x1d1b19, wood: 0x8d8474,
  steel: 0x596063, orange: 0xd5651c, grille: 0x2c2d2f, tar: 0x77736b,
};

const PICTURES = {
  brick: paint.brick, stone: paint.stone, slate: paint.slate, ribs: paint.ribs, paving: paint.paving, strip: paint.strip, bars: paint.bars,
  office: paint.office, flats: paint.flats, works: paint.works, glazing: paint.glazing, decks: paint.decks, mesh: chainLink, sheet,
};

/** Every material of the station, made in steps, a picture at each. Made once for each world, and freed with it. */
export function* lookOf() {
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true, ...o });
  return {
    /** Paint, concrete and all that has a colour and no picture */
    plain: matt({ roughness: 0.75 }),
    brick: matt({ map: map.brick }),
    stone: matt({ map: map.stone }),
    slate: matt({ map: map.slate, roughness: 0.7 }),
    ribs: matt({ map: map.ribs, roughness: 0.55, metalness: 0.2 }),
    paving: matt({ map: map.paving }),
    strip: matt({ map: map.strip, roughness: 0.8 }),
    office: matt({ map: map.office, roughness: 0.45 }),
    pink: matt({ map: map.flats }),
    works: matt({ map: map.works, roughness: 0.7 }),
    glass: matt({ map: map.glazing, roughness: 0.3, metalness: 0.25 }),
    park: matt({ map: map.decks }),
    /** Boards, posters, windows and doors. A little light of their own, as they hang in the shade */
    sheet: matt({ map: map.sheet, emissiveMap: map.sheet, emissive: 0xffffff, emissiveIntensity: 0.18, roughness: 0.5, alphaTest: 0.5 }),
    lit: new THREE.MeshBasicMaterial({ map: map.sheet, vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7) }),
    black: new THREE.MeshStandardMaterial({ color: HUE.black, roughness: 0.5, metalness: 0.3 }),
    car: matt({ roughness: 0.35, metalness: 0.15 }),
    white: new THREE.MeshStandardMaterial({ color: HUE.white, roughness: 0.6 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.8, 1.5) }),
    bars: matt({ map: map.bars, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }),
    mesh: matt({ map: map.mesh, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7 }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
