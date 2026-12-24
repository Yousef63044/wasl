/**
 * input.js — turning pointers into letter paths.
 *
 * One gesture model covers both habits people have with this kind of game:
 *  - drag across neighbouring tiles (the fast way), and
 *  - tap a tile, then tap its neighbours (the careful way, and the only one
 *    that works with a stylus or on a very small screen).
 *
 * A one-tile path stays "sticky" after the finger lifts, so tapping works;
 * a multi-tile path is submitted the moment the finger lifts.
 */

export class PathInput {
  constructor({ canvas, renderer, onPick, onCommit, onChange }) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.onPick = onPick || (() => {});
    this.onCommit = onCommit || (() => {});
    this.onChange = onChange || (() => {});

    this.path = [];
    this.dragging = false;
    this.pointerId = null;

    canvas.addEventListener('pointerdown', this.down, { passive: false });
    canvas.addEventListener('pointermove', this.move, { passive: false });
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  point(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  reset() {
    this.path = [];
    this.dragging = false;
    this.pointerId = null;
    this.renderer.setPath([], { dragging: false });
    this.renderer.setPointer(null);
    this.onChange('');
  }

  down = (e) => {
    if (this.pointerId !== null) return;
    e.preventDefault();
    const p = this.point(e);
    const cell = this.renderer.hitTest(p.x, p.y);
    if (cell < 0) return;

    this.pointerId = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      /* pointer capture is a nicety, not a requirement */
    }

    const last = this.path[this.path.length - 1];
    if (this.path.length && cell === last) {
      this.commit();
      return;
    }
    if (this.path.length && this.path.includes(cell)) {
      this.path = [cell];
      this.renderer.setPath(this.path, { dragging: true });
      this.onChange(this.letters());
    } else if (this.path.length && this.isNext(cell)) {
      this.push(cell);
    } else {
      this.path = [cell];
      this.renderer.setPath(this.path, { dragging: true });
      this.onPick(0);
      this.onChange(this.letters());
    }
    this.dragging = true;
    this.renderer.setPointer(p);
  };

  move = (e) => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    const p = this.point(e);
    this.renderer.setPointer(p);
    const cell = this.renderer.hitTest(p.x, p.y);
    if (cell < 0) return;

    const last = this.path[this.path.length - 1];
    if (cell === last) return;

    const prev = this.path[this.path.length - 2];
    if (cell === prev) {
      this.path.pop();
      this.renderer.setPath(this.path, { dragging: true });
      this.onChange(this.letters());
      return;
    }
    if (this.isNext(cell)) this.push(cell);
  };

  up = (e) => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.dragging = false;
    this.renderer.setPointer(null);

    if (this.path.length >= 3) this.commit();
    else if (this.path.length === 1) this.renderer.setPath(this.path, { dragging: false });
    else this.reset();
  };

  cancel = () => {
    this.pointerId = null;
    this.reset();
  };

  isNext(cell) {
    const last = this.path[this.path.length - 1];
    if (last === undefined) return true;
    if (this.path.includes(cell)) return false;
    const size = this.renderer.board ? this.renderer.board.size : 0;
    if (!size) return false;
    const lr = Math.floor(last / size);
    const lc = last % size;
    const r = Math.floor(cell / size);
    const c = cell % size;
    return Math.abs(lr - r) <= 1 && Math.abs(lc - c) <= 1;
  }

  push(cell) {
    this.path.push(cell);
    this.renderer.setPath(this.path, { dragging: true });
    this.onPick(this.path.length - 1);
    this.onChange(this.letters());
  }

  letters() {
    if (!this.renderer.board) return '';
    return this.path.map((i) => this.renderer.board.cells[i]).join('');
  }

  commit() {
    const path = this.path.slice();
    this.reset();
    if (path.length >= 3) this.onCommit(path);
  }
}
