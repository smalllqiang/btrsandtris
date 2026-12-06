import { describe, expect, it } from 'vitest';
import {
  BOARD_H,
  BOARD_W,
  GRAIN,
  WARNING_Y,
} from './constants';
import { SandtrisGame, type GameEvent } from './engine';
import { rotateMatrix, trimMatrix } from './shapes';

function fillRow(
  game: SandtrisGame,
  row: number,
  color = 1,
  startX = 0,
  endX = BOARD_W,
): void {
  for (let x = startX; x < endX; x += 1) {
    game.grid[row * BOARD_W + x] = color;
  }
}

function countGrains(game: SandtrisGame): number {
  let count = 0;
  for (const cell of game.grid) {
    if (cell !== 0) count += 1;
  }
  return count;
}

function advance(game: SandtrisGame, seconds: number): void {
  const step = 1 / 60;
  const steps = Math.ceil(seconds / step);
  for (let i = 0; i < steps; i += 1) game.update(step);
}

describe('SandtrisGame', () => {
  it('starts with an active piece and a queued next piece', () => {
    const game = new SandtrisGame();
    game.start();

    expect(game.phase).toBe('running');
    expect(game.active).not.toBeNull();
    expect(game.nextPiece).toBeGreaterThanOrEqual(0);
    expect(game.nextPiece).toBeLessThan(7);
    expect(game.elapsed).toBe(0);
  });

  it('hard drops a tetromino into exactly 256 grains', () => {
    const game = new SandtrisGame();
    game.start();

    game.hardDrop();

    expect(game.active).toBeNull();
    expect(countGrains(game)).toBe(4 * GRAIN * GRAIN);
  });

  it('clears a connected same-colour mass that spans left to right', () => {
    const events: GameEvent[] = [];
    const game = new SandtrisGame({
      onEvent: (event) => events.push(event),
    });
    game.start();
    game.grid.fill(0);
    fillRow(game, BOARD_H - 1);
    game.grid[(BOARD_H - 2) * BOARD_W + 20] = 1;

    game.update(1 / 60);

    expect(game.score).toBe((BOARD_W + 1) * 5);
    expect(countGrains(game)).toBe(0);
    expect(events.some((event) => event.type === 'clear')).toBe(true);
    expect(events.some((event) => event.type === 'highscore')).toBe(true);
  });

  it('does not clear a horizontal run that does not reach both walls', () => {
    const game = new SandtrisGame();
    game.start();
    game.grid.fill(0);
    fillRow(game, BOARD_H - 1, 1, 10, 50);

    game.update(1 / 60);

    expect(game.score).toBe(0);
    expect(countGrains(game)).toBe(40);
  });

  it('increases the combo multiplier for chained clears', () => {
    const game = new SandtrisGame();
    game.start();
    game.grid.fill(0);
    fillRow(game, BOARD_H - 1);
    game.update(1 / 60);
    expect(game.score).toBe(400);

    game.grid.fill(0);
    fillRow(game, BOARD_H - 1);
    game.update(0.2);

    expect(game.combo).toBe(2);
    expect(game.score).toBe(1200);
  });

  it('freezes the clock while paused', () => {
    const game = new SandtrisGame();
    game.start();
    advance(game, 0.5);
    const before = game.elapsed;

    game.pause();
    advance(game, 0.5);

    expect(game.phase).toBe('paused');
    expect(game.elapsed).toBeCloseTo(before, 5);

    game.resume();
    advance(game, 0.2);

    expect(game.phase).toBe('running');
    expect(game.elapsed).toBeGreaterThan(before);
  });

  it('makes loose sand fall under gravity', () => {
    const game = new SandtrisGame();
    game.start();
    game.hardDrop();
    game.grid.fill(0);
    game.grid[10] = 4;

    advance(game, 2);

    const topGrain = game.grid.indexOf(4);
    expect(topGrain).toBeGreaterThan(BOARD_W * 20);
  });


  it('keeps the current score as a record when high score is reset mid-run', () => {
    const game = new SandtrisGame();
    game.start();
    game.grid.fill(0);
    fillRow(game, BOARD_H - 1);
    game.update(1 / 60);
    expect(game.highScore).toBe(400);

    game.resetHighScore();
    game.grid.fill(0);
    for (let y = 0; y < WARNING_Y + GRAIN * 4; y += 1) {
      for (let x = 0; x < BOARD_W; x += 1) {
        game.grid[y * BOARD_W + x] = (x + y) % 2 === 0 ? 1 : 2;
      }
    }
    advance(game, 1.5);

    expect(game.phase).toBe('gameover');
    expect(game.highScore).toBe(400);
    expect(game.newRecord).toBe(true);
  });

  it('ends the game when settled sand crosses the warning line', () => {
    const game = new SandtrisGame();
    game.start();
    game.grid.fill(0);

    for (let y = 0; y < WARNING_Y + GRAIN * 4; y += 1) {
      for (let x = 0; x < BOARD_W; x += 1) {
        game.grid[y * BOARD_W + x] = (x + y) % 2 === 0 ? 1 : 2;
      }
    }

    advance(game, 1.5);

    expect(game.phase).toBe('gameover');
  });
});

describe('shape helpers', () => {
  it('rotates a matrix back to itself after four turns', () => {
    const matrix = [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ];
    let rotated = matrix;
    for (let i = 0; i < 4; i += 1) rotated = rotateMatrix(rotated);
    expect(rotated).toEqual(matrix);
  });

  it('trims empty rows and columns for previews', () => {
    const matrix = [
      [0, 0, 0, 0],
      [0, 1, 1, 0],
      [0, 1, 0, 0],
      [0, 0, 0, 0],
    ];
    expect(trimMatrix(matrix)).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });
});
