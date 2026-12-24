/** Drawn and removed by its own animation loop, not by the scene. */
const ANIMATED = 'particles'

/**
 * Items on screen that the scene no longer asks for.
 *
 * `held` is the renderer's own list. Contours and iso-surfaces are added when
 * their filter returns, after the scene was drawn, so a list kept beside the
 * renderer can miss them and leave them on screen after they are switched off.
 */
export function unusedItems(held: Iterable<string>, wanted: ReadonlySet<string>): string[] {
  return [...held].filter((id) => id !== ANIMATED && !wanted.has(id))
}
