import {
  BOARD_H,
  BOARD_W,
  CELLS_X,
  COMBO_WINDOW,
  GRAVITY_PX,
  GRAIN,
  MOVE_SPEED_PX,
  POINTS_PER_GRAIN,
  WARNING_Y,
} from './constants';
import {
  SHAPES,
  cloneMatrix,
  horizontalSpan,
  rotateMatrix,
  type HorizontalSpan,
  type Matrix,
} from './shapes';

export type Phase = 'idle' | 'running' | 'paused' | 'gameover';

export interface ActivePiece {
  readonly serial: number;
  readonly shapeIndex: number;
  matrix: Matrix;
  readonly color: number;
  x: number;
  y: number;
}

export interface OrientationSnapshot {
  serial: number;
  matrix: Matrix;
}

export type GameEvent =
  | { type: 'phase'; phase: Phase; reason?: string }
  | { type: 'spawn'; current: number; next: number }
  | { type: 'rotate' }
  | { type: 'harddrop'; distance: number }
  | {
      type: 'lock';
      color: number;
      x: number;
      y: number;
      hard: boolean;
    }
  | {
      type: 'clear';
      points: number;
      grains: number;
      combo: number;
      color: number;
      centerX: number;
      centerY: number;
    }
  | { type: 'danger'; danger: boolean }
  | { type: 'highscore'; score: number }
  | {
      type: 'gameover';
      score: number;
      elapsed: number;
      highScore: number;
      newRecord: boolean;
    };

export interface GameOptions {
  highScore?: number;
  onEvent?: (event: GameEvent) => void;
}

const ROTATION_KICKS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [-2, 0],
  [2, 0],
  [0, -1],
  [-1, -1],
  [1, -1],
  [0, -2],
];

const CLEAR_SCAN_INTERVAL = 0.14;
const SPAWN_DELAY = 0.2;

function shuffledBag(): number[] {
  const bag = SHAPES.map((_, index) => index);
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export class SandtrisGame {
  readonly grid = new Uint8Array(BOARD_W * BOARD_H);

  phase: Phase = 'idle';
  score = 0;
  elapsed = 0;
  highScore: number;
  combo = 0;
  comboTimer = 0;
  danger = false;
  newRecord = false;

  private activePiece: ActivePiece | null = null;
  private nextShapeIndex = 0;
  private bag: number[] = [];
  private serial = 0;
  private spawnTimer = 0;
  private clearScanTimer = 0;
  private dangerScanTimer = 0;
  private overflowTimer = 0;
  private sandFrame = 0;
  private moveDirection: -1 | 0 | 1 = 0;
  private recordAtStart = 0;
  private visited = new Uint8Array(BOARD_W * BOARD_H);
  private bfsQueue = new Int32Array(BOARD_W * BOARD_H);
  private onEvent: (event: GameEvent) => void;

  constructor(options: GameOptions = {}) {
    this.highScore = Math.max(0, options.highScore ?? 0);
    this.onEvent = options.onEvent ?? (() => undefined);
    this.nextShapeIndex = this.drawShapeIndex();
  }

  get active(): ActivePiece | null {
    return this.activePiece;
  }

  get nextPiece(): number {
    return this.nextShapeIndex;
  }

  get isRunning(): boolean {
    return this.phase === 'running';
  }

  start(): void {
    this.grid.fill(0);
    this.score = 0;
    this.elapsed = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.danger = false;
    this.newRecord = false;
    this.recordAtStart = this.highScore;
    this.activePiece = null;
    this.bag = [];
    this.serial = 0;
    this.spawnTimer = 0;
    this.clearScanTimer = 0;
    this.dangerScanTimer = 0;
    this.overflowTimer = 0;
    this.sandFrame = 0;
    this.moveDirection = 0;
    this.phase = 'running';
    this.nextShapeIndex = this.drawShapeIndex();
    this.emit({ type: 'phase', phase: this.phase });
    this.spawn();
  }

  restart(): void {
    this.start();
  }

  pause(reason = 'manual'): boolean {
    if (this.phase !== 'running') return false;
    this.phase = 'paused';
    this.moveDirection = 0;
    this.emit({ type: 'phase', phase: this.phase, reason });
    return true;
  }

  resume(): boolean {
    if (this.phase !== 'paused') return false;
    this.phase = 'running';
    this.emit({ type: 'phase', phase: this.phase });
    return true;
  }

  resetHighScore(): void {
    this.highScore = 0;
    this.recordAtStart = 0;
    this.newRecord = false;
  }

  togglePause(): void {
    if (this.phase === 'running') {
      this.pause();
    } else if (this.phase === 'paused') {
      this.resume();
    }
  }

  setMoveDirection(direction: -1 | 0 | 1): void {
    this.moveDirection = direction;
  }

  captureOrientation(): OrientationSnapshot | null {
    if (!this.activePiece) return null;
    return {
      serial: this.activePiece.serial,
      matrix: cloneMatrix(this.activePiece.matrix),
    };
  }

  restoreOrientation(snapshot: OrientationSnapshot | null): boolean {
    if (
      !snapshot ||
      !this.activePiece ||
      snapshot.serial !== this.activePiece.serial
    ) {
      return false;
    }

    if (
      !this.canPlace(
        this.activePiece.x,
        this.activePiece.y,
        snapshot.matrix,
      )
    ) {
      return false;
    }

    this.activePiece.matrix = snapshot.matrix;
    return true;
  }

  rotate(direction: 1 | -1 = 1): boolean {
    if (this.phase !== 'running' || !this.activePiece) return false;

    const piece = this.activePiece;
    const rotated = rotateMatrix(piece.matrix, direction);
    const snapOffset = this.wallSnapOffset(
      piece.x,
      horizontalSpan(piece.matrix),
      horizontalSpan(rotated),
    );

    for (const [kickX, kickY] of ROTATION_KICKS) {
      const nextX = piece.x + kickX * GRAIN;
      const nextY = piece.y + kickY * GRAIN;
      if (!this.canPlace(nextX, nextY, rotated)) continue;

      // A wall-hugging piece should stay flush: rotations can add an empty
      // leading/trailing column (L/J, S/Z, T), which would otherwise leave a
      // one-cell gap against the wall the player was already touching.
      const flushX = piece.x + snapOffset;
      piece.x =
        snapOffset !== 0 && this.canPlace(flushX, nextY, rotated)
          ? flushX
          : nextX;
      piece.y = nextY;
      piece.matrix = rotated;
      this.emit({ type: 'rotate' });
      return true;
    }

    return false;
  }

  /**
   * Pixels the piece must shift when rotating to keep its filled cells flush
   * against the wall it is currently touching. Returns 0 when it is not
   * touching exactly one wall, or when the correction would exceed one cell
   * (so the 4-wide I piece keeps its matrix-relative position).
   */
  private wallSnapOffset(
    x: number,
    before: HorizontalSpan,
    after: HorizontalSpan,
  ): number {
    const touchesLeft = x + before.left * GRAIN <= 0.5;
    const touchesRight =
      x + (before.right + 1) * GRAIN >= BOARD_W - 0.5;
    if (touchesLeft === touchesRight) return 0;

    const offset = touchesLeft
      ? (before.left - after.left) * GRAIN
      : (before.right - after.right) * GRAIN;

    return Math.abs(offset) <= GRAIN ? offset : 0;
  }

  hardDrop(): boolean {
    if (this.phase !== 'running' || !this.activePiece) return false;

    let distance = 0;
    while (
      this.canPlace(
        this.activePiece.x,
        this.activePiece.y + 1,
        this.activePiece.matrix,
      )
    ) {
      this.activePiece.y += 1;
      distance += 1;
    }

    this.emit({ type: 'harddrop', distance });
    this.lockPiece(true);
    return true;
  }

  /** Follow a horizontal drag. Returns true if the piece moved. */
  dragTo(targetX: number): boolean {
    if (this.phase !== 'running' || !this.activePiece) return false;

    // Clamp against the filled cells, not the matrix box: a rotated L has an
    // empty leading column that must be allowed to hang past the wall.
    const span = horizontalSpan(this.activePiece.matrix);
    const minX = -span.left * GRAIN;
    const maxX = BOARD_W - (span.right + 1) * GRAIN;
    const clampedTarget = Math.max(minX, Math.min(maxX, targetX));
    let moved = false;
    let guard = 0;

    while (
      Math.abs(this.activePiece.x - clampedTarget) > 0.5 &&
      guard < BOARD_W * 2
    ) {
      const step = Math.sign(clampedTarget - this.activePiece.x);
      if (
        !this.canPlace(
          this.activePiece.x + step,
          this.activePiece.y,
          this.activePiece.matrix,
        )
      ) {
        break;
      }
      this.activePiece.x += step;
      moved = true;
      guard += 1;
    }

    return moved;
  }

  /** Advance the simulation by a fixed timestep (seconds). */
  update(dt: number): void {
    if (this.phase !== 'running') return;

    this.elapsed += dt;

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) this.combo = 0;
    }

    if (this.activePiece) {
      if (this.moveDirection !== 0) {
        this.tryShift(this.moveDirection * MOVE_SPEED_PX * dt);
      }

      const nextY = this.activePiece.y + GRAVITY_PX * dt;
      if (this.canPlace(this.activePiece.x, nextY, this.activePiece.matrix)) {
        this.activePiece.y = nextY;
      } else {
        this.lockPiece(false);
      }
    } else if (this.spawnTimer > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = 0;
        this.spawn();
      }
    }

    this.stepSand();

    this.clearScanTimer -= dt;
    if (this.clearScanTimer <= 0) {
      this.clearScanTimer = CLEAR_SCAN_INTERVAL;
      this.scanForClears();
    }

    this.updateDanger(dt);
  }

  /** True when any settled grain has crossed the warning line. */
  get isOverflowing(): boolean {
    return this.topFilledRow() < WARNING_Y;
  }

  private drawShapeIndex(): number {
    if (this.bag.length === 0) this.bag = shuffledBag();
    return this.bag.pop() ?? 0;
  }

  private spawn(): void {
    if (this.phase !== 'running') return;

    const shapeIndex = this.nextShapeIndex;
    const shape = SHAPES[shapeIndex];
    const matrix = cloneMatrix(shape.matrix);
    const x = Math.floor((CELLS_X - matrix[0].length) / 2) * GRAIN;
    const y = 0;

    this.nextShapeIndex = this.drawShapeIndex();

    if (!this.canPlace(x, y, matrix)) {
      this.endGame();
      return;
    }

    this.serial += 1;
    this.activePiece = {
      serial: this.serial,
      shapeIndex,
      matrix,
      color: shape.color,
      x,
      y,
    };
    this.emit({
      type: 'spawn',
      current: shapeIndex,
      next: this.nextShapeIndex,
    });
  }

  private tryShift(delta: number): boolean {
    if (!this.activePiece) return false;

    let remaining = delta;
    let moved = false;

    while (Math.abs(remaining) > 0.01) {
      const step = Math.sign(remaining) * Math.min(1, Math.abs(remaining));
      if (
        !this.canPlace(
          this.activePiece.x + step,
          this.activePiece.y,
          this.activePiece.matrix,
        )
      ) {
        break;
      }
      this.activePiece.x += step;
      remaining -= step;
      moved = true;
    }

    return moved;
  }

  private canPlace(x: number, y: number, matrix: Matrix): boolean {
    const baseX = Math.round(x);
    const baseY = Math.round(y);

    for (let row = 0; row < matrix.length; row += 1) {
      for (let col = 0; col < matrix[row].length; col += 1) {
        if (!matrix[row][col]) continue;

        const cellX = baseX + col * GRAIN;
        const cellY = baseY + row * GRAIN;

        if (
          cellX < 0 ||
          cellY < 0 ||
          cellX + GRAIN > BOARD_W ||
          cellY + GRAIN > BOARD_H
        ) {
          return false;
        }

        for (let py = 0; py < GRAIN; py += 1) {
          const gridRow = (cellY + py) * BOARD_W;
          for (let px = 0; px < GRAIN; px += 1) {
            if (this.grid[gridRow + cellX + px] !== 0) return false;
          }
        }
      }
    }

    return true;
  }

  private lockPiece(hard: boolean): void {
    if (!this.activePiece || this.phase !== 'running') return;

    const piece = this.activePiece;
    const baseX = Math.round(piece.x);
    const baseY = Math.round(piece.y);
    let lockedX = 0;
    let lockedY = 0;
    let lockedCells = 0;

    for (let row = 0; row < piece.matrix.length; row += 1) {
      for (let col = 0; col < piece.matrix[row].length; col += 1) {
        if (!piece.matrix[row][col]) continue;

        const cellX = baseX + col * GRAIN;
        const cellY = baseY + row * GRAIN;
        lockedX += cellX;
        lockedY += cellY;
        lockedCells += 1;

        for (let py = 0; py < GRAIN; py += 1) {
          const offset = (cellY + py) * BOARD_W + cellX;
          for (let px = 0; px < GRAIN; px += 1) {
            this.grid[offset + px] = piece.color;
          }
        }
      }
    }

    this.activePiece = null;
    this.spawnTimer = SPAWN_DELAY;
    this.clearScanTimer = Math.min(this.clearScanTimer, 0.06);

    if (lockedCells > 0) {
      this.emit({
        type: 'lock',
        color: piece.color,
        x: lockedX / lockedCells,
        y: lockedY / lockedCells,
        hard,
      });
    }
  }

  private stepSand(): void {
    const grid = this.grid;
    let moved = false;

    for (let y = BOARD_H - 2; y >= 0; y -= 1) {
      const rowStart = y * BOARD_W;
      const belowStart = (y + 1) * BOARD_W;
      const leftToRight = ((y + this.sandFrame) & 1) === 0;
      const start = leftToRight ? 0 : BOARD_W - 1;
      const end = leftToRight ? BOARD_W : -1;
      const step = leftToRight ? 1 : -1;

      for (let x = start; x !== end; x += step) {
        const index = rowStart + x;
        const color = grid[index];
        if (color === 0) continue;

        if (grid[belowStart + x] === 0) {
          grid[belowStart + x] = color;
          grid[index] = 0;
          moved = true;
          continue;
        }

        const canLeft = x > 0 && grid[belowStart + x - 1] === 0;
        const canRight =
          x < BOARD_W - 1 && grid[belowStart + x + 1] === 0;

        if (!canLeft && !canRight) continue;

        let targetX = x;
        if (canLeft && canRight) {
          targetX = Math.random() < 0.5 ? x - 1 : x + 1;
        } else if (canLeft) {
          targetX = x - 1;
        } else {
          targetX = x + 1;
        }

        grid[belowStart + targetX] = color;
        grid[index] = 0;
        moved = true;
      }
    }

    if (moved) this.sandFrame += 1;
  }

  private scanForClears(): void {
    const grid = this.grid;
    const visited = this.visited;
    const queue = this.bfsQueue;
    visited.fill(0);

    let clearedGrains = 0;
    let clearedColor = 0;
    let centerX = 0;
    let centerY = 0;
    let found = false;

    for (let y = 0; y < BOARD_H; y += 1) {
      const index = y * BOARD_W;
      if (grid[index] === 0 || visited[index] !== 0) continue;

      const color = grid[index];
      let head = 0;
      let tail = 0;
      let touchesRight = false;
      queue[tail] = index;
      tail += 1;
      visited[index] = 1;

      while (head < tail) {
        const current = queue[head];
        head += 1;

        const cx = current % BOARD_W;
        if (cx === BOARD_W - 1) touchesRight = true;

        const neighbors = [
          current - 1,
          current + 1,
          current - BOARD_W,
          current + BOARD_W,
        ];

        for (let n = 0; n < neighbors.length; n += 1) {
          const neighbor = neighbors[n];
          if (neighbor < 0 || neighbor >= grid.length) continue;
          if (visited[neighbor] !== 0) continue;
          if (grid[neighbor] !== color) continue;

          const nx = neighbor % BOARD_W;
          if (Math.abs(nx - cx) > 1) continue;

          visited[neighbor] = 1;
          queue[tail] = neighbor;
          tail += 1;
        }
      }

      if (!touchesRight) continue;

      for (let i = 0; i < tail; i += 1) {
        const cell = queue[i];
        if (!found) {
          clearedColor = color;
          found = true;
        }
        const cx = cell % BOARD_W;
        const cy = (cell - cx) / BOARD_W;
        centerX += cx;
        centerY += cy;
        clearedGrains += 1;
        grid[cell] = 0;
      }
    }

    if (!found || clearedGrains === 0) return;

    this.combo =
      this.comboTimer > 0 ? Math.min(this.combo + 1, 99) : 1;
    this.comboTimer = COMBO_WINDOW;
    const multiplier = Math.min(this.combo, 8);
    const points = clearedGrains * POINTS_PER_GRAIN * multiplier;
    this.score += points;

    this.emit({
      type: 'clear',
      points,
      grains: clearedGrains,
      combo: this.combo,
      color: clearedColor,
      centerX: centerX / clearedGrains / BOARD_W,
      centerY: centerY / clearedGrains / BOARD_H,
    });

    if (this.score > this.highScore) {
      this.highScore = this.score;
      if (this.score > this.recordAtStart) this.newRecord = true;
      this.emit({ type: 'highscore', score: this.highScore });
    }

    this.clearScanTimer = Math.max(this.clearScanTimer, 0.18);
  }

  private topFilledRow(): number {
    for (let y = 0; y < BOARD_H; y += 1) {
      const start = y * BOARD_W;
      for (let x = 0; x < BOARD_W; x += 1) {
        if (this.grid[start + x] !== 0) return y;
      }
    }
    return BOARD_H;
  }

  private updateDanger(dt: number): void {
    this.dangerScanTimer -= dt;
    if (this.dangerScanTimer > 0) return;

    this.dangerScanTimer = 0.15;
    const top = this.topFilledRow();

    if (top < WARNING_Y) {
      if (this.overflowTimer === 0) this.overflowTimer = 1.05;
    } else {
      this.overflowTimer = 0;
    }

    const nextDanger =
      top < WARNING_Y + GRAIN * 2 || this.overflowTimer > 0;
    if (nextDanger !== this.danger) {
      this.danger = nextDanger;
      this.emit({ type: 'danger', danger: this.danger });
    }

    if (this.overflowTimer > 0) {
      this.overflowTimer -= dt;
      if (this.overflowTimer <= 0) {
        this.overflowTimer = 0;
        this.endGame();
      }
    }
  }

  private endGame(): void {
    if (this.phase === 'gameover') return;

    this.phase = 'gameover';
    this.activePiece = null;
    this.moveDirection = 0;
    this.spawnTimer = 0;
    this.pauseTimerCleanup();

    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.newRecord = this.score > this.recordAtStart;
      this.emit({ type: 'highscore', score: this.highScore });
    }

    this.emit({ type: 'phase', phase: this.phase, reason: 'gameover' });
    this.emit({
      type: 'gameover',
      score: this.score,
      elapsed: this.elapsed,
      highScore: this.highScore,
      newRecord: this.newRecord,
    });
  }

  private pauseTimerCleanup(): void {
    this.overflowTimer = 0;
    this.comboTimer = 0;
    this.combo = 0;
    this.danger = false;
  }

  private emit(event: GameEvent): void {
    this.onEvent(event);
  }
}
