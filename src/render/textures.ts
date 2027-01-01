import * as THREE from 'three';

/** Every surface texture is drawn here at start-up, so there is nothing to download. */

/** The next seed is (seed × 48271) mod (2³¹ − 1), worked out by adding the upper bits to the lower ones: `%` takes three times as long, and a picture asks for up to half a million. */
export function random(seed: number) {
  return () => {
    const next = seed * 48271;
    const high = Math.floor(next / 0x80000000);
    seed = next - high * 0x80000000 + high;
    if (seed >= 0x7fffffff) seed -= 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function repeating<T extends THREE.Texture>(t: T, color = true): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  [el.width, el.height] = [w, h];
  draw(el.getContext('2d')!);
  return repeating(new THREE.CanvasTexture(el));
}

/** Speckle a canvas so that flat colors do not look like plastic. */
function speckle(c: CanvasRenderingContext2D, amount: number, seed: number) {
  const { width, height } = c.canvas;
  const image = c.getImageData(0, 0, width, height);
  const r = random(seed);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = (r() - 0.5) * amount;
    for (let k = 0; k < 3; k++) image.data[i + k] += v;
  }
  c.putImageData(image, 0, 0);
}

/** Crushed stone covering 2 m, with a matching normal map. */
export function stones() {
  const n = 512;
  const across = 44;
  const r = random(7);
  const cell = Array.from({ length: across * across }, () => ({ x: r(), y: r(), shade: r(), tx: r() - 0.5, ty: r() - 0.5, warm: r() }));
  const height = new Float32Array(n * n);
  const color = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [u, v] = [(i / n) * across, (j / n) * across];
      let [d1, d2] = [9, 9];
      let own = cell[0];
      let [ox, oy] = [0, 0];
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const [cx, cy] = [Math.floor(u) + a, Math.floor(v) + b];
          const c = cell[((cy + across) % across) * across + ((cx + across) % across)];
          const [dx, dy] = [u - cx - c.x, v - cy - c.y];
          const d = Math.hypot(dx, dy);
          if (d < d1) { d2 = d1; d1 = d; own = c; [ox, oy] = [dx, dy]; } else if (d < d2) d2 = d;
        }
      }
      const gap = Math.min((d2 - d1) * 3, 1);
      const p = j * n + i;
      height[p] = gap * (0.7 + 0.3 * own.shade) + (ox * own.tx + oy * own.ty) * 1.3;
      const s = (95 + 95 * own.shade) * (0.35 + 0.65 * gap);
      color.set([s * (1 + 0.05 * own.warm), s, s * (1 - 0.06 * own.warm), 255], p * 4);
    }
  }
  const normal = new Uint8Array(n * n * 4);
  const at = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)];
  const v = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      v.set((at(i - 1, j) - at(i + 1, j)) * 1.6, (at(i, j - 1) - at(i, j + 1)) * 1.6, 1).normalize();
      normal.set([(v.x * 0.5 + 0.5) * 255, (v.y * 0.5 + 0.5) * 255, (v.z * 0.5 + 0.5) * 255, 255], (j * n + i) * 4);
    }
  }
  return {
    map: repeating(new THREE.DataTexture(color, n, n)),
    normalMap: repeating(new THREE.DataTexture(normal, n, n), false),
  };
}

export const concrete = () => canvas(256, 256, (c) => {
  c.fillStyle = '#d8d5cd';
  c.fillRect(0, 0, 256, 256);
  const r = random(3);
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(${r() > 0.5 ? '255,255,250' : '90,85,75'},${0.05 * r()})`;
    c.beginPath();
    c.ellipse(r() * 256, r() * 256, 8 + r() * 50, 8 + r() * 30, r() * 3, 0, 7);
    c.fill();
  }
  speckle(c, 26, 4);
});

export const asphalt = () => canvas(256, 256, (c) => {
  c.fillStyle = '#6d6d6c';
  c.fillRect(0, 0, 256, 256);
  speckle(c, 46, 5);
});

/** A spray of leaves on a clear background, white so that each tree can be tinted. */
export const leaves = () => {
  const t = canvas(256, 256, (c) => {
    const r = random(11);
    for (let i = 0; i < 1500; i++) {
      const a = r() * 6.283;
      // Ragged, so that a spray does not read as a disc.
      const d = Math.sqrt(r()) * 118 * (0.68 + 0.2 * Math.sin(a * 5 + 1) + 0.12 * Math.sin(a * 11));
      const shade = Math.round(135 + 115 * r());
      c.fillStyle = `rgb(${shade},${shade},${Math.round(shade * 0.86)})`;
      c.beginPath();
      c.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 3 + r() * 5, 2 + r() * 2, r() * 3.14, 0, 7);
      c.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
};

/** Chain-link fence, 3 m long and as tall as the fence, with one post. */
export const chainLink = () => canvas(512, 256, (c) => {
  c.strokeStyle = 'rgba(150,156,156,0.85)';
  c.lineWidth = 1.5;
  for (let x = -256; x < 512; x += 16) {
    c.beginPath();
    c.moveTo(x, 0); c.lineTo(x + 256, 256);
    c.moveTo(x + 256, 0); c.lineTo(x, 256);
    c.stroke();
  }
  c.fillStyle = '#8b908f';
  c.fillRect(0, 0, 512, 7);
  c.fillRect(0, 0, 10, 256);
});

export type Facade = 'house' | 'commercial' | 'shed' | 'hall' | 'tower' | 'garage';
/** One window bay by one floor. The left edge has no window, so narrow walls can use it alone. */
export const facade = (kind: Facade) => canvas(256, 256, (c) => {
  const windowAt = (x: number, y: number, w: number, h: number, frame: string) => {
    c.fillStyle = frame;
    c.fillRect(x - 6, y - 6, w + 12, h + 14);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#6f8291');
    g.addColorStop(1, '#2c363d');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = frame;
    c.fillRect(x, y + h / 2 - 2, w, 4);
  };
  c.fillStyle = '#e6e4de';
  c.fillRect(0, 0, 256, 256);
  if (kind === 'house' || kind === 'shed') {
    for (let y = 0; y < 256; y += 12) { c.fillStyle = 'rgba(40,40,40,0.2)'; c.fillRect(0, y, 256, 2); }
    speckle(c, 10, 21);
    if (kind === 'house') windowAt(90, 66, 76, 108, '#f6f5f1');
  } else if (kind === 'hall') {
    // Glass from floor to floor between slim posts, with a band at the foot of each floor
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#9fb4bf');
    g.addColorStop(1, '#5d717c');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#e9ebea';
    c.fillRect(0, 222, 256, 34);
    for (const x of [0, 128]) c.fillRect(x, 0, 9, 256);
    c.fillRect(0, 84, 256, 6);
  } else if (kind === 'tower') {
    speckle(c, 12, 25);
    c.fillStyle = 'rgba(40,40,40,0.35)';
    c.fillRect(0, 0, 256, 3);
    c.fillRect(0, 0, 3, 256);
    windowAt(96, 20, 64, 206, '#8e9494');
  } else if (kind === 'garage') {
    // A wall as high as a car's bonnet, and the dark of a parking deck over it
    speckle(c, 12, 26);
    const g = c.createLinearGradient(0, 30, 0, 150);
    g.addColorStop(0, '#15181b');
    g.addColorStop(1, '#3a3f42');
    c.fillStyle = g;
    c.fillRect(22, 30, 234, 120);
    c.fillStyle = 'rgba(40,40,40,0.3)';
    c.fillRect(0, 150, 256, 3);
  } else {
    const r = random(22);
    for (let y = 0; y < 256; y += 8) {
      for (let x = (y / 8) % 2 ? -10 : 0; x < 256; x += 20) {
        const v = 200 + 45 * r();
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(x, y, 18, 6);
      }
    }
    windowAt(52, 60, 152, 120, '#c9c8c4');
  }
});

/** Bays of `FACTORY` metres on one picture of a large plain building, and the width of each */
export const FACTORY = { bays: 6, bay: 6 };

/** The whole height of a warehouse wall: a base course, high windows, doors, downpipes and a parapet. Metal sheets or concrete panels. */
export const factory = (kind: 'metal' | 'panels') => canvas(1536, 384, (c) => {
  const wide = 1536 / FACTORY.bays;
  const [m, up] = [wide / FACTORY.bay, 384 / 9]; // pixels per metre across, and up a wall 9 m high
  const box = (x: number, from: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x * m, 384 - (from + h) * up, w * m, h * up);
  };
  box(0, 0, 36, 9, '#e6e4de');
  if (kind === 'metal') for (let x = 0; x < 36; x += 0.3) box(x, 0, 0.1, 9, 'rgba(30,30,30,0.15)');
  speckle(c, 12, kind === 'metal' ? 23 : 24);
  box(0, 0, 36, kind === 'metal' ? 1.1 : 0.4, '#a9a6a0');
  for (let bay = 0; bay < FACTORY.bays; bay++) {
    const x = bay * FACTORY.bay;
    if (kind === 'panels') { box(x, 0, 0.08, 9, 'rgba(40,40,40,0.45)'); box(x, 6.9, 6, 0.06, 'rgba(40,40,40,0.25)'); }
    // One bay in six has a loading door, and one a door for people. The others have windows.
    if (bay === 1) {
      box(x + 0.9, 0, 4.2, 4.6, '#8d8b86');
      box(x + 1.1, 0, 3.8, 4.4, '#c6c8c8');
      for (let h = 0.4; h < 4.4; h += 0.4) box(x + 1.1, h, 3.8, 0.05, 'rgba(30,30,30,0.35)');
      box(x + 0.6, 4.9, 4.8, 0.22, '#77756f');
    } else if (bay === 4) {
      box(x + 2.3, 0, 1.4, 2.4, '#8d8b86');
      box(x + 2.45, 0, 1.1, 2.25, '#5d666b');
      box(x + 2, 2.7, 2, 0.14, '#77756f');
    }
    if (bay !== 1 && (kind === 'metal' || bay % 2 === 0)) {
      box(x + 0.8, 5.2, 4.4, 1.3, '#bdbbb5');
      for (let i = 0; i < 3; i++) box(x + 0.95 + i * 1.4, 5.32, 1.25, 1.06, i % 2 ? '#48565f' : '#3a464e');
    }
    if (bay % 3 === 2) { box(x + 5.75, 0, 0.13, 8.6, '#8f8d88'); box(x + 5.88, 0, 0.07, 8.6, 'rgba(20,20,20,0.3)'); }
  }
  box(0, 8.6, 36, 0.4, '#b5b3ad');
  box(0, 8.52, 36, 0.08, 'rgba(20,20,20,0.4)');
});

/** Bays on one picture of the wall of a small station */
export const DEPOT = 4;
/** Two floors of a small station. Below are two windows, a door, and a plain piece of wall; above there is a window in place of the door. */
export const depot = () => canvas(1024, 512, (c) => {
  c.fillStyle = '#eceae4';
  c.fillRect(0, 0, 1024, 512);
  speckle(c, 10, 27);
  c.fillStyle = '#8d877c';
  c.fillRect(0, 482, 1024, 30);
  c.fillStyle = '#f4f2ec';
  for (const y of [0, 256]) c.fillRect(0, y, 1024, 20);
  const opening = (x: number, y: number, w: number, h: number) => {
    c.fillStyle = '#6a6358';
    c.fillRect(x - 9, y - 9, w + 18, h + 18);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#71838f');
    g.addColorStop(1, '#2b353c');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = '#6a6358';
    c.fillRect(x + w / 2 - 3, y, 6, h);
  };
  for (const [x, y] of [[86, 74], [342, 74], [598, 74], [86, 330], [342, 330]]) { opening(x, y, 84, 100); c.fillRect(x, y + 46, 84, 5); }
  opening(588, 314, 104, 168);
  c.fillRect(588, 406, 104, 76);
});

/** Width of a name board's picture against its height */
export const BOARD = 1024 / 212;
/** A station's name, in the colours of its railroad. */
export const sign = (name: string, { ground, stripes }: { ground: string; stripes: string[] }) => canvas(1024, 212, (c) => {
  c.fillStyle = ground;
  c.fillRect(0, 0, 1024, 212);
  const thick = 21 / stripes.length;
  stripes.forEach((color, i) => { c.fillStyle = color; c.fillRect(0, 177 + i * thick, 1024, thick); });
  c.fillStyle = '#ffffff';
  c.font = '600 138px "Helvetica Neue", Helvetica, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(name, 512, 96, 972);
});
