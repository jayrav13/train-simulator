import type { PerspectiveCamera } from 'three';

/** So many more pictures follow the last change, as one thing can lead to another a little later */
const AFTER = 15;
/** One is drawn this often in any case, ms: a change that nobody told of is then late, not lost */
const ANYWAY = 1000;
/** The camera has moved if it is this far from where the last picture was taken, m, or has turned by this, as a share of a half turn */
const [MOVED, TURNED] = [1e-4, 1e-6];

/**
 * Decides whether a new picture is needed. While the trip runs, each frame has one. While it stands still, paused or
 * behind the menu, the last one stays on the screen until something changes: that saves the graphics card nearly all its work.
 */
export class Still {
  private left = AFTER;
  private last = -Infinity;
  /** Position, turn and lens of the camera in the last picture */
  private readonly seen: number[] = Array<number>(23).fill(Infinity);

  /** Something has changed, or may have. */
  wake() { this.left = AFTER; }

  /** `now` in ms. If it says yes, the picture must be drawn. */
  needs(moving: boolean, camera: PerspectiveCamera, now: number): boolean {
    if (moving || this.moved(camera)) this.wake();
    if (this.left > 0) this.left--;
    else if (now - this.last < ANYWAY) return false;
    this.last = now;
    camera.position.toArray(this.seen, 0);
    camera.quaternion.toArray(this.seen, 3);
    camera.projectionMatrix.toArray(this.seen, 7);
    return true;
  }

  private moved({ position: p, quaternion: q, projectionMatrix: { elements } }: PerspectiveCamera) {
    const { seen } = this;
    if (Math.max(Math.abs(p.x - seen[0]), Math.abs(p.y - seen[1]), Math.abs(p.z - seen[2])) > MOVED) return true;
    if (Math.max(Math.abs(q.x - seen[3]), Math.abs(q.y - seen[4]), Math.abs(q.z - seen[5]), Math.abs(q.w - seen[6])) > TURNED) return true;
    for (let i = 0; i < 16; i++) if (Math.abs(elements[i] - seen[7 + i]) > TURNED) return true;
    return false;
  }
}
