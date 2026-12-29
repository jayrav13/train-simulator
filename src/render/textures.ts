import * as THREE from 'three';

/** Every surface texture is drawn here at start-up, so there is nothing to download. */

export function random(seed: number) {
  return () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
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

export type Facade = 'house' | 'commercial' | 'industrial' | 'shed';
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
  } else if (kind === 'commercial') {
    const r = random(22);
    for (let y = 0; y < 256; y += 8) {
      for (let x = (y / 8) % 2 ? -10 : 0; x < 256; x += 20) {
        const v = 200 + 45 * r();
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(x, y, 18, 6);
      }
    }
    windowAt(52, 60, 152, 120, '#c9c8c4');
  } else {
    for (let x = 0; x < 256; x += 16) { c.fillStyle = 'rgba(30,30,30,0.16)'; c.fillRect(x, 0, 6, 256); }
    speckle(c, 12, 23);
  }
});

export const sign = (name: string) => canvas(1024, 160, (c) => {
  c.fillStyle = '#17365f';
  c.fillRect(0, 0, 1024, 160);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 138, 1024, 6);
  c.font = '600 92px "Helvetica Neue", Helvetica, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(name, 512, 72, 980);
});
