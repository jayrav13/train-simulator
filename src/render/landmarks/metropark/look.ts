import * as THREE from 'three';
import { chainLink } from '../../textures';
import { fading } from '../../wires';
import * as paint from './paint';
import { sheet } from './sheet';

/** Colours of things without a picture. The steel of the station is a dark grey-green, its roofs are dark red. */
export const HUE = {
  steel: 0x343a39, steelPale: 0x4c5452, red: 0x672523, redDark: 0x4c1d1c, black: 0x1b1c1e, pier: 0xaaa9a2, wall: 0xb4b2aa, dark: 0x23221f, wood: 0x6b6055,
  yellow: 0xd28a1e, pole: 0x4b3a31, poleRust: 0x5d4031, rust: 0x6b4a34, tar: 0x55585a, white: 0xdcdad2, bollard: 0xd9b024, beige: 0xb7a98f, rock: 0x8b8a88, kerb: 0xaaa79e, insulator: 0x5a2f20, zinc: 0x8d9290,
};

const PICTURES = {
  paving: paint.paving, strip: paint.strip, seams: paint.seams, ribs: paint.ribs, deck: paint.deck, brick: paint.brick, cast: paint.cast, planks: paint.planks, grass: paint.grass,
  panes: paint.panes, fins: paint.fins, art: paint.art, mesh: chainLink, sheet,
};

/** Every material of the station, a picture at each step. Made once for each world, and freed with it. */
export function* lookOf() {
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true, ...o });
  return {
    /** Paint, concrete and all that has a colour and no picture */
    plain: matt({ roughness: 0.66 }),
    /** What hangs on wires, and fades with them close to the camera */
    glaze: fading(matt({ roughness: 0.66 })),
    paving: matt({ map: map.paving }),
    strip: matt({ map: map.strip, roughness: 0.8 }),
    seams: matt({ map: map.seams, roughness: 0.5, metalness: 0.15 }),
    ribs: matt({ map: map.ribs, roughness: 0.55 }),
    deck: matt({ map: map.deck, roughness: 0.7, side: THREE.DoubleSide }),
    brick: matt({ map: map.brick }),
    cast: matt({ map: map.cast }),
    planks: matt({ map: map.planks }),
    grass: matt({ map: map.grass, roughness: 1 }),
    panes: matt({ map: map.panes, roughness: 0.22, metalness: 0.35 }),
    fins: matt({ map: map.fins, roughness: 0.5 }),
    /** Signs, posters and doors. A little light of their own, as they hang in the shade */
    sheet: matt({ map: map.sheet, emissiveMap: map.sheet, emissive: 0xffffff, emissiveIntensity: 0.14, roughness: 0.5, alphaTest: 0.5 }),
    lit: new THREE.MeshBasicMaterial({ map: map.sheet, vertexColors: true, color: new THREE.Color(1.3, 1.3, 1.3), alphaTest: 0.5 }),
    black: new THREE.MeshStandardMaterial({ color: HUE.black, roughness: 0.5, metalness: 0.3 }),
    rock: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.8, 1.5) }),
    /** Glass that one looks through, as good as nothing in front, and the coloured one */
    glass: new THREE.MeshStandardMaterial({ color: 0x9db4b8, transparent: true, opacity: 0.14, roughness: 0.08, metalness: 0.4, depthWrite: false, side: THREE.DoubleSide }),
    art: new THREE.MeshStandardMaterial({ map: map.art, emissiveMap: map.art, emissive: 0xffffff, emissiveIntensity: 0.1, transparent: true, roughness: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    mesh: matt({ map: map.mesh, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7 }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
