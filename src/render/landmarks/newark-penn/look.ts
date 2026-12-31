import * as THREE from 'three';
import * as draw from './pictures';

/** Shade for what is under the roof: the sky reaches it only through glass. */
export const SHADE = { wall: 0xd2cdc2, steel: 0xcfcbc2, floor: 0xd9d3c6, deep: 0xaeaaa0, roof: 0xc2beb4 };

const standard = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, ...o });
/** Lit from behind or within: brighter than a white wall in the sun, so that it glows. */
const lit = (map: THREE.Texture | null, strength: number, o: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ map, color: new THREE.Color(strength, strength, strength), ...o });

/** What the station is made of. Each material is made when first used, and freed with the world. */
export class Look {
  private readonly made = new Map<string, THREE.Material>();
  private get<T extends THREE.Material>(name: string, make: () => T): T {
    if (!this.made.has(name)) this.made.set(name, make());
    return this.made.get(name) as T;
  }

  /** Draw pictures ahead, one at each step. Otherwise the first piece that uses many of them would hold up the picture on the screen. */
  *ahead(...names: Exclude<keyof Look, 'ahead'>[]): Generator<undefined, void> {
    for (const name of names) {
      void this[name];
      yield;
    }
  }

  get brick() { return this.get('brick', () => standard({ map: draw.brick() })); }
  get stone() { return this.get('stone', () => standard({ map: draw.limestone() })); }
  get granite() { return this.get('granite', () => standard({ map: draw.granite(), roughness: 0.7 })); }
  get paint() { return this.get('paint', () => standard({ map: draw.paint(), roughness: 0.8, metalness: 0.15 })); }
  get girder() { return this.get('girder', () => standard({ map: draw.girder(), roughness: 0.8, metalness: 0.15 })); }
  get slab() { return this.get('slab', () => standard({ map: draw.slab() })); }
  get soffit() { return this.get('soffit', () => standard({ map: draw.soffit() })); }
  get tar() { return this.get('tar', () => standard({ map: draw.tar() })); }
  get bayOutside() { return this.get('bayOutside', () => standard({ map: draw.bayOutside() })); }
  get bayInside() {
    return this.get('bayInside', () => {
      const { map, glow } = draw.bayInside();
      return standard({ map, emissiveMap: glow, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 2.2 });
    });
  }
  get glassBelow() { return this.get('glassBelow', () => lit(draw.glassBelow(), 2.4)); }
  get glassAbove() { return this.get('glassAbove', () => standard({ map: draw.glassAbove(), roughness: 0.3, metalness: 0.25 })); }
  /** The dark of an opening that nothing is built behind */
  get dark() { return this.get('dark', () => new THREE.MeshBasicMaterial({ color: 0x06070a })); }
  /** Boards lit from within */
  get signs() { return this.get('signs', () => lit(draw.signs(), 1.5)); }
  get lamp() { return this.get('lamp', () => lit(null, 1)); }
  get pool() { return this.get('pool', () => lit(draw.pool(), 1, { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); }
  get facade() { return this.get('facade', () => standard({ map: draw.facade() })); }
  get archClock() { return this.get('archClock', () => standard({ map: draw.arch('clock') })); }
  get archSun() { return this.get('archSun', () => standard({ map: draw.arch('sun') })); }
  get frieze() { return this.get('frieze', () => standard({ map: draw.frieze() })); }
  get portal() { return this.get('portal', () => standard({ map: draw.portal() })); }
  get metal() { return this.get('metal', () => standard({ color: 0xb9bcbc, roughness: 0.45, metalness: 0.7 })); }
  get insulator() { return this.get('insulator', () => standard({ roughness: 0.35 })); }
  get yellow() { return this.get('yellow', () => standard({ color: 0xb8922a, roughness: 0.85 })); }
}
