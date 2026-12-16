import { describe, expect, it } from 'vitest'
import { windowChrome } from '../../../renderer/lib/windowChrome'

const MAC_ELECTRON = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) openfoam-studio/1.0.3 Chrome/138.0.0.0 Electron/37.2.0 Safari/537.36'
const WIN_ELECTRON = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) openfoam-studio/1.0.3 Chrome/138.0.0.0 Electron/37.2.0 Safari/537.36'
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36'

describe('windowChrome', () => {
  it('reports the inset traffic lights in the macOS app', () => {
    expect(windowChrome(MAC_ELECTRON)).toBe('mac')
  })
  it('reports the caption-button overlay in the Windows app', () => {
    expect(windowChrome(WIN_ELECTRON)).toBe('win')
  })
  it('reports nothing in an ordinary browser, which draws its own frame', () => {
    expect(windowChrome(MAC_CHROME)).toBeNull()
  })
})
