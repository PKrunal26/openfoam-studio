import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'ofs-probe',
  component: 'Pane',
  requestId: 'ofs-probe-mesh',
  props: {
    title: 'Mesh (ofs-probe)',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>'
// A valid 1×1 PNG: the engine refuses an Image whose PNG has no IHDR chunk.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

test('registers /ofs-probe-pane at session start', async ($, on) => {
  const registered: string[] = []
  on('command.register', (_, e) => { registered.push(e.name); return { value: { command: e.name } } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(registered).toContain('ofs-probe-pane')
})

test('the command opens the pane and says whether the surface placed it', async ($, on) => {
  let placed = true
  on('ui.open', () => ({ value: placed ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'no surface attached' } }))
  const run = () => $.command.run({
    command: 'ofs-probe-pane',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  expect((await run()).text).toBe('Mesh pane opened beside the chat.')
  placed = false
  expect((await run()).text).toBe('This surface did not place the pane.')
})

test('the pane draws the mesh on every surface: PNG on terminal, SVG elsewhere', async ($, on) => {
  on('fs.read', (_, e) => ({ value: String(e.path).endsWith('.png') ? { base64: PNG_B64 } : SVG }))
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const label = await ui.find({ type: 'Text', text: /surface:/ })
    expect(label?.text).toContain(surface === 'terminal' ? 'PNG' : 'SVG')
    if (surface === 'terminal') expect(await ui.find({ type: 'Image' })).toBeTruthy()
    else expect(await ui.find({ type: 'Svg' })).toBeTruthy()
    await ui.unmount()
  }
})
