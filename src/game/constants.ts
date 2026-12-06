/** The playfield is 10 x 20 tetromino cells. */
export const CELLS_X = 10;
export const CELLS_Y = 20;

/** Every cell is made of 8 x 8 individual grains of sand. */
export const GRAIN = 8;
export const BOARD_W = CELLS_X * GRAIN;
export const BOARD_H = CELLS_Y * GRAIN;

/** The danger line sits four cells below the top edge. */
export const WARNING_ROW = 4;
export const WARNING_Y = WARNING_ROW * GRAIN;

/** Piece gravity, in board pixels per second. */
export const GRAVITY_PX = 10.5;

/** Player-controlled horizontal movement, in board pixels per second. */
export const MOVE_SPEED_PX = 76;

/** Points awarded per cleared grain, before the combo multiplier. */
export const POINTS_PER_GRAIN = 5;

/** How long a combo stays alive after a clear, in seconds. */
export const COMBO_WINDOW = 5;

/** A line must connect left to right before it can be cleared. */
export const COLORS = {
  1: { name: '红', hex: '#ff5d58' },
  2: { name: '黄', hex: '#f5c84b' },
  3: { name: '蓝', hex: '#5c95ff' },
  4: { name: '绿', hex: '#54cf8e' },
} as const;

export type ColorId = keyof typeof COLORS;
export type ThemeName = 'dark' | 'light';
