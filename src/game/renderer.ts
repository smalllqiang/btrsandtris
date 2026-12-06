import {
  BOARD_H,
  BOARD_W,
  GRAIN,
  type ThemeName,
} from './constants';
import type { SandtrisGame } from './engine';

type RGB = readonly [number, number, number];

const BASE_COLORS: Record<ThemeName, Record<number, RGB>> = {
  dark: {
    1: [255, 94, 86],
    2: [246, 199, 68],
    3: [90, 145, 255],
    4: [82, 207, 140],
  },
  light: {
    1: [222, 62, 56],
    2: [210, 154, 24],
    3: [47, 105, 220],
    4: [37, 151, 92],
  },
};

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function mix(color: RGB, target: RGB, amount: number): RGB {
  return [
    clampChannel(color[0] + (target[0] - color[0]) * amount),
    clampChannel(color[1] + (target[1] - color[1]) * amount),
    clampChannel(color[2] + (target[2] - color[2]) * amount),
  ];
}

function toPixel(color: RGB): number {
  return (
    (255 << 24) |
    (color[2] << 16) |
    (color[1] << 8) |
    color[0]
  ) >>> 0;
}

function hash(x: number, y: number, color: number): number {
  let value = Math.imul(x + 37, 374761393);
  value ^= Math.imul(y + 91, 668265263);
  value ^= Math.imul(color + 13, 1274126177);
  value ^= value >>> 13;
  return (value >>> 0) % 16;
}

export class BoardRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels: Uint32Array;
  private palettes: number[][] = [];

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error('Canvas 2D is unavailable.');

    canvas.width = BOARD_W;
    canvas.height = BOARD_H;
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.imageData = this.ctx.createImageData(BOARD_W, BOARD_H);
    this.pixels = new Uint32Array(this.imageData.data.buffer);
    this.setTheme('dark');
  }

  setTheme(theme: ThemeName): void {
    const source = BASE_COLORS[theme];
    this.palettes = [];

    for (let color = 0; color <= 4; color += 1) {
      const base = source[color];
      if (!base) {
        this.palettes[color] = [];
        continue;
      }

      const shades: RGB[] = [
        mix(base, [8, 7, 8], theme === 'dark' ? 0.58 : 0.48),
        mix(base, [8, 7, 8], 0.25),
        base,
        mix(base, [255, 255, 255], theme === 'dark' ? 0.13 : 0.08),
        mix(base, [255, 255, 255], theme === 'dark' ? 0.34 : 0.22),
        mix(base, [255, 255, 255], theme === 'dark' ? 0.06 : 0.02),
      ];

      this.palettes[color] = shades.map(toPixel);
    }
  }

  draw(game: SandtrisGame): void {
    const pixels = this.pixels;
    pixels.fill(0);

    const grid = game.grid;
    for (let y = 0; y < BOARD_H; y += 1) {
      const rowStart = y * BOARD_W;
      for (let x = 0; x < BOARD_W; x += 1) {
        const color = grid[rowStart + x];
        if (color === 0) continue;

        const palette = this.palettes[color];
        if (!palette) continue;
        const variant = this.variantFor(x, y, color);
        pixels[rowStart + x] = palette[variant];
      }
    }

    const active = game.active;
    if (active) {
      const palette = this.palettes[active.color];
      const baseX = Math.round(active.x);
      const baseY = Math.round(active.y);
      const matrix = active.matrix;

      for (let row = 0; row < matrix.length; row += 1) {
        for (let col = 0; col < matrix[row].length; col += 1) {
          if (!matrix[row][col]) continue;

          const aboveEmpty = !matrix[row - 1]?.[col];
          const belowEmpty = !matrix[row + 1]?.[col];
          const leftEmpty = !matrix[row][col - 1];
          const rightEmpty = !matrix[row][col + 1];

          const cellX = baseX + col * GRAIN;
          const cellY = baseY + row * GRAIN;

          for (let py = 0; py < GRAIN; py += 1) {
            const y = cellY + py;
            if (y < 0 || y >= BOARD_H) continue;
            const rowStart = y * BOARD_W;

            for (let px = 0; px < GRAIN; px += 1) {
              const x = cellX + px;
              if (x < 0 || x >= BOARD_W) continue;

              let variant = this.variantFor(x, y, active.color);
              if (py === 0 && aboveEmpty) variant = 4;
              else if (px === 0 && leftEmpty) variant = 4;
              else if (py === GRAIN - 1 && belowEmpty) variant = 0;
              else if (px === GRAIN - 1 && rightEmpty) variant = 0;

              if (palette) pixels[rowStart + x] = palette[variant];
            }
          }
        }
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
  }

  clear(): void {
    this.ctx.clearRect(0, 0, BOARD_W, BOARD_H);
  }

  private variantFor(x: number, y: number, color: number): number {
    const bucket = hash(x, y, color);
    if (bucket === 0) return 4;
    if (bucket < 3) return 0;
    if (bucket < 6) return 2;
    if (bucket < 11) return 1;
    return 3;
  }
}
