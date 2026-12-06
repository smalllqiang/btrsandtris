import type { ColorId } from './constants';

export interface ShapeDefinition {
  id: 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
  name: string;
  color: ColorId;
  matrix: number[][];
}

export type Matrix = number[][];

export interface HorizontalSpan {
  /** Matrix column of the leftmost filled cell. */
  left: number;
  /** Matrix column of the rightmost filled cell. */
  right: number;
}

const SHAPE_LIST: ShapeDefinition[] = [
  {
    id: 'I',
    name: '长条',
    color: 3,
    matrix: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
  },
  {
    id: 'O',
    name: '方块',
    color: 2,
    matrix: [
      [1, 1],
      [1, 1],
    ],
  },
  {
    id: 'T',
    name: 'T 形',
    color: 1,
    matrix: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  {
    id: 'S',
    name: 'S 形',
    color: 4,
    matrix: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
  },
  {
    id: 'Z',
    name: 'Z 形',
    color: 4,
    matrix: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
  },
  {
    id: 'J',
    name: 'J 形',
    color: 3,
    matrix: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  {
    id: 'L',
    name: 'L 形',
    color: 2,
    matrix: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
];

export const SHAPES = SHAPE_LIST;

export function cloneMatrix(matrix: Matrix): Matrix {
  return matrix.map((row) => [...row]);
}

/** Rotate a square matrix. direction 1 = clockwise, -1 = counter-clockwise. */
export function rotateMatrix(matrix: Matrix, direction: 1 | -1 = 1): Matrix {
  const size = matrix.length;
  const result: Matrix = Array.from({ length: size }, () =>
    Array<number>(size).fill(0),
  );

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (direction === 1) {
        result[col][size - 1 - row] = matrix[row][col];
      } else {
        result[size - 1 - col][row] = matrix[row][col];
      }
    }
  }

  return result;
}

/**
 * Columns spanned by the filled cells of a matrix. Matrices keep empty columns
 * from their square rotation, so movement limits must use this span rather
 * than the raw matrix width.
 */
export function horizontalSpan(matrix: Matrix): HorizontalSpan {
  let left = -1;
  let right = -1;

  for (let row = 0; row < matrix.length; row += 1) {
    for (let col = 0; col < matrix[row].length; col += 1) {
      if (!matrix[row][col]) continue;
      if (left < 0 || col < left) left = col;
      if (col > right) right = col;
    }
  }

  if (right < 0) {
    const width = matrix[0]?.length ?? 0;
    return { left: 0, right: width - 1 };
  }

  return { left, right };
}

/** Trim a matrix to the occupied bounding box, for the next-piece preview. */
export function trimMatrix(matrix: Matrix): Matrix {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;

  for (let row = 0; row < matrix.length; row += 1) {
    for (let col = 0; col < matrix[row].length; col += 1) {
      if (!matrix[row][col]) continue;
      minX = Math.min(minX, col);
      minY = Math.min(minY, row);
      maxX = Math.max(maxX, col);
      maxY = Math.max(maxY, row);
    }
  }

  if (maxX < 0) return [];

  return matrix
    .slice(minY, maxY + 1)
    .map((row) => row.slice(minX, maxX + 1));
}
