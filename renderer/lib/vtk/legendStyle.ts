// Text styles for the vtk.js colour legend (ScalarBarActor). It paints its
// labels on a canvas and defaults to a serif face; the app's faces are IBM
// Plex Sans for the title and IBM Plex Mono for numbers. Pure TypeScript.

const SANS = '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif'
const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace'

export interface LegendTextStyle {
  fontColor: string
  /** CSS font-style or weight, the first word of the canvas font string. */
  fontStyle: string
  fontFamily: string
}

/** Title and tick styles for a light or dark viewport. Size stays with vtk.js. */
export function legendTextStyles(mode: 'dark' | 'light'): { axis: LegendTextStyle; tick: LegendTextStyle } {
  const fontColor = mode === 'dark' ? '#ffffff' : '#0e1518'
  return {
    axis: { fontColor, fontStyle: '500', fontFamily: SANS },
    tick: { fontColor, fontStyle: 'normal', fontFamily: MONO },
  }
}
