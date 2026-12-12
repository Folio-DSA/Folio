// Columns count inward from the first dot on each side. Rows count from
// the top, with -1 denoting the last visible row. Each route runs from
// offscreen through two bends to its terminal dot.
export const spacing = 22
export const firstColumn = (width: number) => ((width - spacing) / 2) % spacing
export type Point = readonly [column: number, row: number]
export type Route = readonly [Point, Point, Point, Point]
type Art = {
  left: Route
  right: Route
  upper: Point
  lower: Point
  compact: readonly [Route, Route]
}

export const art = {
  home: {
    left: [[-1, 5], [4, 5], [10, 11], [14, 11]],
    right: [[-1, 23], [3, 23], [8, 18], [12, 18]],
    upper: [9, 4], lower: [9, 25],
    compact: [[[-1, 1], [1, 1], [3, 3], [5, 3]], [[-1, -1], [1, -1], [3, -3], [5, -3]]],
  },
  results: {
    left: [[-1, 9], [1, 9], [4, 6], [6, 6]],
    right: [[-1, 5], [1, 5], [4, 8], [6, 8]],
    upper: [2, 2], lower: [2, 15],
    compact: [[[-1, 2], [0, 2], [2, 0], [4, 0]], [[-1, 0], [1, 0], [3, 2], [5, 2]]],
  },
  reader: {
    left: [[-1, 2], [2, 2], [6, 6], [9, 6]],
    right: [[-1, 19], [2, 19], [6, 15], [9, 15]],
    upper: [5, 3], lower: [5, 19],
    compact: [[[-1, 1], [0, 1], [1, 0], [3, 0]], [[-1, 2], [1, 2], [3, 0], [6, 0]]],
  },
  signIn: {
    left: [[-1, 15], [3, 15], [8, 10], [12, 10]],
    right: [[-1, 8], [4, 8], [9, 13], [12, 13]],
    upper: [7, 5], lower: [7, 18],
    compact: [[[-1, 0], [1, 0], [3, 2], [5, 2]], [[-1, -1], [1, -1], [3, -3], [6, -3]]],
  },
  overview: {
    left: [[-1, 6], [0, 6], [2, 8], [4, 8]],
    right: [[-1, 14], [0, 14], [2, 12], [4, 12]],
    upper: [1, 4], lower: [1, 16],
    compact: [[[-1, 4], [0, 4], [1, 5], [3, 5]], [[-1, 8], [0, 8], [1, 7], [3, 7]]],
  },
  content: {
    left: [[-1, 13], [0, 13], [2, 11], [4, 11]],
    right: [[-1, 6], [0, 6], [2, 8], [4, 8]],
    upper: [1, 3], lower: [1, 19],
    compact: [[[-1, 7], [0, 7], [1, 6], [3, 6]], [[-1, 4], [0, 4], [1, 5], [3, 5]]],
  },
  accounts: {
    left: [[-1, 8], [0, 8], [2, 6], [4, 6]],
    right: [[-1, 12], [0, 12], [2, 14], [4, 14]],
    upper: [1, 5], lower: [1, 14],
    compact: [[[-1, 6], [0, 6], [1, 5], [3, 5]], [[-1, 7], [0, 7], [1, 8], [3, 8]]],
  },
} as const satisfies Record<string, Art>
