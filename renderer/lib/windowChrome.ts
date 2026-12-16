/**
 * The desktop window hides its native title bar (demo/electron-main.cjs), so the
 * app's own header has to make room for the window controls and act as the drag
 * handle. macOS keeps inset traffic lights on the left; Windows and Linux draw a
 * caption-button overlay on the right. An ordinary browser has its own frame.
 */
export type WindowChrome = 'mac' | 'win'

export function windowChrome(userAgent: string): WindowChrome | null {
  if (!/\bElectron\//.test(userAgent)) return null
  return /Macintosh|Mac OS X/.test(userAgent) ? 'mac' : 'win'
}

export function applyWindowChrome(root: HTMLElement = document.documentElement): void {
  const chrome = windowChrome(navigator.userAgent)
  if (chrome) root.classList.add('electron', `electron-${chrome}`)
}
