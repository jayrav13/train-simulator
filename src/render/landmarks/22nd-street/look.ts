import * as THREE from 'three';
import { chainLink, concrete } from '../../textures';
import * as paint from './paint';
import { sheet } from './sheet';

/** Colours of things without a picture */
export const HUE = {
  black: 0x25272a, yellow: 0xc99a22, frame: 0x4b2622, roof: 0x6b3a34, zinc: 0x8f9594, pipe: 0x8c887d, pipeDark: 0x6d5140, concrete: 0xaaa69b, pale: 0xbdb9ad,
  bin: 0x8f897b, red: 0x9f2f28, blue: 0x2f4f78, brown: 0x5f4233, sheet: 0xa3a9a8, insulator: 0xb9c0bf, coping: 0x918b7e, dark: 0x3a3834,
};

const PICTURES = {
  ceiling: paint.ceiling, column: paint.column, board: paint.board, asphalt: paint.asphalt, strip: paint.strip, gravel: paint.gravel,
  stone: paint.stone, plants: paint.plants, slab: concrete, mesh: chainLink, sheet,
};

/** Every material of the station, made in steps, a picture at each. Made once for each world, and freed with it. */
export function* lookOf() {
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.93, vertexColors: true, ...o });
  return {
    /** Paint, steel and all that has a colour and no picture */
    plain: matt({ roughness: 0.65 }),
    ceiling: matt({ map: map.ceiling }),
    column: matt({ map: map.column }),
    board: matt({ map: map.board }),
    /** Level or small things of concrete */
    slab: matt({ map: map.slab }),
    asphalt: matt({ map: map.asphalt }),
    strip: matt({ map: map.strip, roughness: 0.85 }),
    gravel: matt({ map: map.gravel }),
    stone: matt({ map: map.stone }),
    plants: new THREE.MeshLambertMaterial({ map: map.plants, alphaTest: 0.4, side: THREE.DoubleSide }),
    mesh: matt({ map: map.mesh, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7 }),
    /** Boards, paintings and painted words. A little light of their own, as all hang in the shade */
    sheet: matt({ map: map.sheet, emissiveMap: map.sheet, emissive: 0xffffff, emissiveIntensity: 0.07, roughness: 0.6, alphaTest: 0.5 }),
    /** Amber letters and lamps */
    lit: new THREE.MeshBasicMaterial({ map: map.sheet, vertexColors: true, color: new THREE.Color(1.6, 1.6, 1.6) }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fa3a6, transparent: true, opacity: 0.22, roughness: 0.15, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
