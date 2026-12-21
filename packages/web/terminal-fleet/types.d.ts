// Resolve the upstream encoder's type-only workspace import without a package dependency.
declare module 'bun-vt' {
  export type Cell = import('./bun-vt/cell').Cell
  export type CellStyle = import('./bun-vt/cell').CellStyle
  export type Color = import('./bun-vt/color').Color
  export type Terminal = import('./bun-vt/terminal').Terminal
}
