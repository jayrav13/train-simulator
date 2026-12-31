import * as THREE from 'three';
import { share } from '../../free';
import { Board } from './board';
import { bench, bin, globes, lampPost } from './models';
import { armBay, beton, crossBay, edge, glazing, grating, paving, pinkStone, precast, seamed, slats, towerWall, waiting } from './paint';
import { posters } from './posters';
import { signs } from './signs';
import { BAY } from './site';

/** How much of the sky's light reaches under the building */
const SHADE = 0.4;

/** The pictures that repeat over its walls and floors */
const PICTURES = { precast, pinkStone, armBay: () => armBay(BAY), crossBay, towerWall, seamed, beton, glazing, waiting, slats, paving, edge, grating };

/** Every material of the station, made in steps, a picture at each. Made once for each world, and freed with it. */
export function* lookOf() {
  const matt = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true, ...o });
  const map = {} as Record<keyof typeof PICTURES, THREE.Texture>;
  for (const name of Object.keys(PICTURES) as (keyof typeof PICTURES)[]) {
    map[name] = PICTURES[name]();
    yield;
  }
  const signAtlas = signs();
  yield;
  const posterAtlas = posters();
  yield;
  const board = new Board();
  yield;
  /** Signs and posters are lit from behind, so that they read in the shade */
  const lit = (map: THREE.Texture, glow: number) => new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.45, metalness: 0.55 });
  return {
    precast: matt({ map: map.precast }),
    pink: matt({ map: map.pinkStone }),
    arm: matt({ map: map.armBay }),
    cross: matt({ map: map.crossBay }),
    tower: matt({ map: map.towerWall }),
    roof: matt({ map: map.seamed, roughness: 0.42, metalness: 0.3, side: THREE.DoubleSide }),
    flatRoof: matt({ map: map.beton }),
    glass: new THREE.MeshStandardMaterial({ map: map.glazing, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false }),
    beton: matt({ map: map.beton, envMapIntensity: 0.7 }),
    // Under the building.
    inside: matt({ map: map.precast, envMapIntensity: SHADE }),
    waiting: matt({ map: map.waiting, envMapIntensity: SHADE + 0.15 }),
    ceiling: matt({ map: map.slats, envMapIntensity: SHADE, roughness: 0.6, metalness: 0.3 }),
    paving: matt({ map: map.paving, roughness: 0.85 }),
    edge: new THREE.MeshStandardMaterial({ map: map.edge, roughness: 0.8, alphaTest: 0.5 }),
    grating: matt({ map: map.grating, roughness: 0.6, metalness: 0.5, envMapIntensity: SHADE }),
    black,
    signAtlas, posterAtlas, flaps: board,
    signs: lit(signAtlas.texture, 0.45),
    posters: lit(posterAtlas.texture, 0.3),
    board: lit(board.texture, 0.7),
    frame: matt({ roughness: 0.5, metalness: 0.5 }),
    /** Shapes that are copied many times; they outlast each part of the station */
    shapes: { bench: share(bench()), bin: share(bin()), post: share(lampPost()), globe: share(globes()), hand: share(new THREE.BoxGeometry(1, 1, 0.05).translate(0, 0.38, 0)) },
    /** White globes and strip lights; brighter than white, so that they glow */
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.5, 2.2) }),
    strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.3, 3) }),
  };
}
export type Look = ReturnType<typeof lookOf> extends Generator<void, infer L> ? L : never;
