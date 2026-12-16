// A coarse backward-facing-step mesh and three ways to draw it: a PNG, an SVG
// and a self-contained interactive HTML viewer. Plain Node, no dependencies.
import zlib from 'node:zlib'

/** Cells as [x0, y0, x1, y1] quads: inlet channel plus the two layers after the step. */
export function stepMesh() {
  const cells = []
  const block = (x0, x1, nx, y0, y1, ny) => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      cells.push([x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny, x0 + ((x1 - x0) * (i + 1)) / nx, y0 + ((y1 - y0) * (j + 1)) / ny])
    }
  }
  block(-5, 0, 10, 1, 2, 4)
  block(0, 20, 30, 0, 1, 4)
  block(0, 20, 30, 1, 2, 4)
  // Boundary segments by patch, [x0, y0, x1, y1].
  const patches = {
    inlet: [[-5, 1, -5, 2]],
    outlet: [[20, 0, 20, 2]],
    walls: [[-5, 2, 20, 2], [-5, 1, 0, 1], [0, 1, 0, 0], [0, 0, 20, 0]],
  }
  return { cells, patches, bounds: { xmin: -5, xmax: 20, ymin: 0, ymax: 2 } }
}

export const PATCH_COLORS = { inlet: [49, 104, 142], outlet: [53, 183, 121], walls: [68, 58, 131] }

// ── PNG ──────────────────────────────────────────────────────────────────────
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** The mesh as a PNG: pale cells, dark cell edges, coloured boundary patches. */
export function meshPng(width = 960, height = 150) {
  const { cells, patches, bounds } = stepMesh()
  const pad = 20
  const scale = Math.min((width - 2 * pad) / (bounds.xmax - bounds.xmin), (height - 2 * pad) / (bounds.ymax - bounds.ymin))
  const px = (x) => Math.round(pad + (x - bounds.xmin) * scale)
  const py = (y) => Math.round(height - pad - (y - bounds.ymin) * scale)
  const rgb = Buffer.alloc(width * height * 3, 0xf4)
  const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < width && y < height) rgb.set(c, (y * width + x) * 3) }
  const line = (x0, y0, x1, y1, c, thick = 0) => {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      for (let t = -thick; t <= thick; t++) { set(x0 + (dx < -dy ? t : 0), y0 + (dx >= -dy ? t : 0), c) }
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
    }
  }
  for (const [x0, y0, x1, y1] of cells) {
    for (let y = py(y1); y <= py(y0); y++) for (let x = px(x0); x <= px(x1); x++) set(x, y, [223, 233, 230])
  }
  for (const [x0, y0, x1, y1] of cells) {
    line(px(x0), py(y0), px(x1), py(y0), [40, 50, 54]); line(px(x1), py(y0), px(x1), py(y1), [40, 50, 54])
    line(px(x1), py(y1), px(x0), py(y1), [40, 50, 54]); line(px(x0), py(y1), px(x0), py(y0), [40, 50, 54])
  }
  for (const [name, segs] of Object.entries(patches)) {
    for (const [x0, y0, x1, y1] of segs) line(px(x0), py(y0), px(x1), py(y1), PATCH_COLORS[name], 1)
  }
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4)
  header[8] = 8; header[9] = 2 // 8-bit RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ── SVG ──────────────────────────────────────────────────────────────────────
/** The mesh as an SVG document (well under the 128 KB a pane accepts). */
export function meshSvg(width = 960, height = 150) {
  const { cells, patches, bounds } = stepMesh()
  const pad = 20
  const scale = Math.min((width - 2 * pad) / (bounds.xmax - bounds.xmin), (height - 2 * pad) / (bounds.ymax - bounds.ymin))
  const px = (x) => (pad + (x - bounds.xmin) * scale).toFixed(1)
  const py = (y) => (height - pad - (y - bounds.ymin) * scale).toFixed(1)
  const cellPath = cells.map(([x0, y0, x1, y1]) => `M${px(x0)} ${py(y0)}H${px(x1)}V${py(y1)}H${px(x0)}Z`).join('')
  const patchLines = Object.entries(patches).map(([name, segs]) => {
    const [r, g, b] = PATCH_COLORS[name]
    return `<path d="${segs.map(([x0, y0, x1, y1]) => `M${px(x0)} ${py(y0)}L${px(x1)} ${py(y1)}`).join('')}" stroke="rgb(${r},${g},${b})" stroke-width="3" fill="none"><title>${name}</title></path>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f4f7f7"/><path d="${cellPath}" fill="#dfe9e6" stroke="#283236" stroke-width="0.6"/>${patchLines}</svg>`
}

// ── Interactive viewer ───────────────────────────────────────────────────────
/**
 * A self-contained page: the mesh extruded to 3D, drag to rotate, wheel to
 * zoom. With `mcpApp`, it also does the MCP Apps handshake with its host.
 */
export function viewerHtml({ mcpApp = false } = {}) {
  const data = JSON.stringify({ ...stepMesh(), colors: PATCH_COLORS })
  const handshake = mcpApp ? `
  // MCP Apps: introduce ourselves to the host over postMessage (JSON-RPC).
  const status = (t) => { document.getElementById('host').textContent = t }
  window.addEventListener('message', (ev) => {
    const m = ev.data
    if (!m || m.jsonrpc !== '2.0') return
    if (m.id === 1 && m.result) {
      status('MCP App: host answered ui/initialize (' + (m.result.hostInfo?.name || 'host') + ')')
      window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*')
    } else if (m.method) {
      status('MCP App: host sent ' + m.method)
    }
  })
  window.parent.postMessage({ jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {
    protocolVersion: '2025-06-18', appInfo: { name: 'ofs-probe-viewer', version: '0.1.0' }, appCapabilities: {} } }, '*')
  status('MCP App: waiting for the host')` : `document.getElementById('host').textContent = 'Opened as a page (Browser pane or browser)'`
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>ofs-probe mesh viewer</title>
<style>
  html,body{margin:0;height:100%;background:#f4f7f7;font:13px/1.4 ui-sans-serif,system-ui,sans-serif;color:#0e1518}
  #bar{position:absolute;left:10px;top:8px;right:10px;display:flex;gap:14px;align-items:center}
  #bar b{font-weight:600} #host{color:#3b484d} .k{display:inline-block;width:10px;height:10px;margin-right:4px}
  canvas{display:block;width:100%;height:100%;min-height:320px;cursor:grab}
</style></head>
<body>
<div id="bar"><b>Backward-facing step · probe</b><span>drag to rotate · wheel to zoom</span>
<span><i class="k" style="background:rgb(49,104,142)"></i>inlet <i class="k" style="background:rgb(53,183,121)"></i>outlet <i class="k" style="background:rgb(68,58,131)"></i>walls</span><span id="host"></span></div>
<canvas id="c"></canvas>
<script>
  const M = ${data};
  const DEPTH = 1.5
  const cx = (M.bounds.xmin + M.bounds.xmax) / 2, cy = (M.bounds.ymin + M.bounds.ymax) / 2
  const edges = []
  for (const [x0, y0, x1, y1] of M.cells) for (const z of [0, DEPTH]) {
    edges.push([[x0, y0, z], [x1, y0, z], null], [[x1, y0, z], [x1, y1, z], null], [[x1, y1, z], [x0, y1, z], null], [[x0, y1, z], [x0, y0, z], null])
  }
  for (const [name, segs] of Object.entries(M.patches)) for (const [x0, y0, x1, y1] of segs) {
    for (const z of [0, DEPTH]) edges.push([[x0, y0, z], [x1, y1, z], name])
    edges.push([[x0, y0, 0], [x0, y0, DEPTH], name], [[x1, y1, 0], [x1, y1, DEPTH], name])
  }
  const c = document.getElementById('c'), g = c.getContext('2d')
  let yaw = -0.5, pitch = 0.35, zoom = 1
  function draw() {
    const w = c.width = c.clientWidth * devicePixelRatio, h = c.height = c.clientHeight * devicePixelRatio
    g.fillStyle = '#f4f7f7'; g.fillRect(0, 0, w, h)
    const s = zoom * Math.min(w / 28, h / 6)
    const P = ([x, y, z]) => {
      x -= cx; y -= cy; z -= DEPTH / 2
      const x1 = x * Math.cos(yaw) + z * Math.sin(yaw), z1 = -x * Math.sin(yaw) + z * Math.cos(yaw)
      const y1 = y * Math.cos(pitch) - z1 * Math.sin(pitch)
      return [w / 2 + x1 * s, h / 2 - y1 * s]
    }
    for (const pass of [false, true]) for (const [a, b, name] of edges) {
      if (!!name !== pass) continue
      const [ax, ay] = P(a), [bx, by] = P(b)
      g.strokeStyle = name ? 'rgb(' + M.colors[name].join(',') + ')' : 'rgba(40,50,54,0.35)'
      g.lineWidth = (name ? 2.5 : 1) * devicePixelRatio
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke()
    }
  }
  let drag = null
  c.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing' }
  c.onpointermove = (e) => { if (!drag) return; yaw += (e.clientX - drag[0]) * 0.01; pitch += (e.clientY - drag[1]) * 0.01; drag = [e.clientX, e.clientY]; draw() }
  c.onpointerup = () => { drag = null; c.style.cursor = 'grab' }
  c.onwheel = (e) => { e.preventDefault(); zoom *= Math.exp(-e.deltaY * 0.001); draw() }
  addEventListener('resize', draw); draw()
  ${handshake}
</script></body></html>`
}
