import type { Register } from 'claude-code'

// A side pane with the test mesh: an SVG where the surface draws SVG (desktop,
// VS Code, mobile), a PNG where it draws pictures (terminal). Opened with
// /ofs-probe-pane.
const PANE = 'ofs-probe-mesh'
const ALT = 'Backward-facing step mesh: 280 cells, inlet blue, outlet green, walls purple'

let svg: string | null = null
let png: string | null = null

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ofs-probe-pane',
      description: 'ofs-probe: show the test mesh in a side pane',
    })

    return next(e)
  })

  on('command.run', { command: 'ofs-probe-pane' }, async $ => {
    const { isPlaced } = await $.ui.open({ id: PANE, title: 'Mesh (ofs-probe)' })

    return { text: isPlaced ? 'Mesh pane opened beside the chat.' : 'This surface did not place the pane.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    if (e.surface === 'terminal') {
      const { Box, Text, Image } = $.ui.resolve(e)
      png ??= (await $.fs.read(`${$.plugin.root}/assets/mesh.png`, { as: 'bytes' })).base64

      return (
        <Box flexDirection="column">
          <Text dimColor>surface: terminal · PNG Image (kitty, Ghostty, iTerm2 3.5+)</Text>
          <Image source={{ png }} columns={80} rows={8} alt={ALT} />
        </Box>
      )
    }

    const { Box, Text, Svg } = $.ui.resolve(e)
    svg ??= await $.fs.read(`${$.plugin.root}/assets/mesh.svg`)

    return (
      <Box flexDirection="column">
        <Text dimColor>surface: {e.surface} · SVG</Text>
        <Svg source={svg} alt={ALT} isInteractive />
      </Box>
    )
  })
}
