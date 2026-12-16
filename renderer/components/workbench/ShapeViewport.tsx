import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { Bounds, GeometryPart, Vec3 } from '@/lib/caseModel'

export type TransformMode = 'translate' | 'rotate' | 'scale'
export type PartPatch = Pick<GeometryPart, 'position' | 'size' | 'rotation'>

/** Ask the viewport to frame something; bump `nonce` to repeat the same target. */
export interface FrameRequest { target: 'parts' | 'tunnel'; nonce: number }

interface Props {
  parts: GeometryPart[]
  tunnel: Bounds | null
  /** Body length, for snapping and default framing. */
  length: number
  selectedId: string | null
  mode: TransformMode
  frame: FrameRequest
  onSelect: (id: string | null) => void
  onChange: (id: string, patch: PartPatch) => void
}

const DEG = Math.PI / 180
const round = (v: number) => Math.round(v * 1000) / 1000

function token(name: string, fallback: string): THREE.Color {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return new THREE.Color(value || fallback)
}

function unitGeometry(kind: GeometryPart['kind']): THREE.BufferGeometry {
  if (kind === 'sphere') return new THREE.SphereGeometry(0.5, 48, 24)
  if (kind === 'cylinder') return new THREE.CylinderGeometry(0.5, 0.5, 1, 48).rotateX(Math.PI / 2) // axis along z
  return new THREE.BoxGeometry(1, 1, 1)
}

interface View {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  orbit: OrbitControls
  gizmo: TransformControls
  partsGroup: THREE.Group
  tunnelGroup: THREE.Group
  meshes: Map<string, THREE.Mesh>
  dispose: () => void
}

/** three.js editor for Case Model parts. z is up, flow runs along +x. */
export function ShapeViewport({ parts, tunnel, length, selectedId, mode, frame, onSelect, onChange }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<View | null>(null)
  const handlers = useRef({ onSelect, onChange })
  handlers.current = { onSelect, onChange }

  // One renderer, scene and control set for the component's lifetime.
  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(window.devicePixelRatio)
    renderer.setClearColor(token('--paper', '#ffffff'))
    el.appendChild(renderer.domElement)

    THREE.Object3D.DEFAULT_UP.set(0, 0, 1)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 5000)
    camera.up.set(0, 0, 1)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9599, 1.6))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(-3, -5, 8)
    scene.add(sun)

    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    const gizmo = new TransformControls(camera, renderer.domElement)
    gizmo.setSize(0.85)
    scene.add(gizmo.getHelper())

    const partsGroup = new THREE.Group()
    const tunnelGroup = new THREE.Group()
    scene.add(tunnelGroup, partsGroup)

    gizmo.addEventListener('dragging-changed', (event) => {
      orbit.enabled = !event.value
      const mesh = gizmo.object as THREE.Mesh | undefined
      if (event.value || !mesh) return
      handlers.current.onChange(mesh.userData.id as string, {
        position: mesh.position.toArray().map(round) as Vec3,
        size: mesh.scale.toArray().map((v) => round(Math.abs(v))) as Vec3,
        rotation: [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z].map((r) => round(r / DEG)) as Vec3,
      })
    })

    // Click (not drag) picks a part; empty space clears the selection.
    const down = new THREE.Vector2()
    const onDown = (e: PointerEvent) => down.set(e.clientX, e.clientY)
    const onUp = (e: PointerEvent) => {
      if (gizmo.dragging || down.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 4) return
      const rect = renderer.domElement.getBoundingClientRect()
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
      const ray = new THREE.Raycaster()
      ray.setFromCamera(ndc, camera)
      const hit = ray.intersectObjects([...partsGroup.children], false)[0]
      handlers.current.onSelect(hit ? (hit.object.userData.id as string) : null)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el
      if (!w || !h) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()

    let raf = 0
    const tick = () => { orbit.update(); renderer.render(scene, camera); raf = requestAnimationFrame(tick) }
    tick()

    view.current = {
      renderer, scene, camera, orbit, gizmo, partsGroup, tunnelGroup, meshes: new Map(),
      dispose: () => {
        cancelAnimationFrame(raf)
        observer.disconnect()
        renderer.domElement.removeEventListener('pointerdown', onDown)
        renderer.domElement.removeEventListener('pointerup', onUp)
        gizmo.detach(); gizmo.dispose(); orbit.dispose()
        scene.traverse((o) => {
          const m = o as THREE.Mesh
          m.geometry?.dispose()
          const mat = m.material as THREE.Material | THREE.Material[] | undefined
          ;(Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose())
        })
        renderer.dispose()
        renderer.domElement.remove()
      },
    }
    return () => { view.current?.dispose(); view.current = null }
  }, [])

  // Rebuild part meshes from the model.
  useEffect(() => {
    const v = view.current
    if (!v) return
    for (const mesh of v.meshes.values()) {
      v.partsGroup.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.children.forEach((c) => { (c as THREE.LineSegments).geometry.dispose(); ((c as THREE.LineSegments).material as THREE.Material).dispose() })
    }
    v.meshes.clear()
    const solid = token('--line-strong', '#c5cfd1')
    const selected = token('--primary', '#177e7a')
    const selectedFill = token('--primary-tint', '#e2f2f1')
    const hole = token('--bad', '#c4352b')
    const edge = token('--ink-3', '#68777c')
    for (const part of parts) {
      const isSelected = part.id === selectedId
      const material = part.hole
        ? new THREE.MeshStandardMaterial({ color: hole, transparent: true, opacity: 0.22, depthWrite: false })
        : new THREE.MeshStandardMaterial({ color: isSelected ? selectedFill : solid, roughness: 0.75, metalness: 0 })
      const mesh = new THREE.Mesh(unitGeometry(part.kind), material)
      mesh.userData.id = part.id
      mesh.position.fromArray(part.position)
      mesh.scale.fromArray(part.size)
      const r = part.rotation ?? [0, 0, 0]
      mesh.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ')
      const lines = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, 30),
        new THREE.LineBasicMaterial({ color: part.hole ? hole : isSelected ? selected : edge, transparent: true, opacity: part.hole || isSelected ? 0.95 : 0.55 }),
      )
      mesh.add(lines)
      v.partsGroup.add(mesh)
      v.meshes.set(part.id, mesh)
    }
    const target = selectedId ? v.meshes.get(selectedId) : undefined
    if (target) v.gizmo.attach(target)
    else v.gizmo.detach()
  }, [parts, selectedId])

  useEffect(() => {
    const v = view.current
    if (!v) return
    v.gizmo.setMode(mode)
    v.gizmo.setTranslationSnap(length / 20)
    v.gizmo.setRotationSnap(15 * DEG)
    v.gizmo.setScaleSnap(null)
  }, [mode, length])

  // Ground grid, tunnel outline and the inflow arrow.
  useEffect(() => {
    const v = view.current
    if (!v) return
    v.tunnelGroup.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.Material | undefined
      mat?.dispose()
    })
    v.tunnelGroup.clear()
    const ink4 = token('--ink-4', '#98a5a9')
    const line = token('--line', '#e1e7e8')
    const primary = token('--primary', '#177e7a')
    const area = tunnel ?? { min: [-3 * length, -3 * length, 0] as Vec3, max: [3 * length, 3 * length, 3 * length] as Vec3 }
    const span = Math.max(area.max[0] - area.min[0], area.max[1] - area.min[1])
    const step = length / 4
    const divisions = Math.max(4, Math.min(400, Math.round(span / step)))
    const grid = new THREE.GridHelper(divisions * step, divisions, line, line)
    grid.rotateX(Math.PI / 2)
    grid.position.set((area.min[0] + area.max[0]) / 2, (area.min[1] + area.max[1]) / 2, 0)
    v.tunnelGroup.add(grid)
    if (tunnel) {
      const size = tunnel.max.map((m, i) => m - tunnel.min[i])
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])),
        new THREE.LineBasicMaterial({ color: ink4 }),
      )
      box.position.set(...(tunnel.min.map((m, i) => m + size[i] / 2) as Vec3))
      const inlet = new THREE.Mesh(
        new THREE.PlaneGeometry(size[1], size[2]),
        new THREE.MeshBasicMaterial({ color: primary, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
      )
      inlet.rotation.set(Math.PI / 2, Math.PI / 2, 0)
      inlet.position.set(tunnel.min[0], tunnel.min[1] + size[1] / 2, tunnel.min[2] + size[2] / 2)
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(tunnel.min[0], 0, length), length * 2, primary, length * 0.4, length * 0.2)
      v.tunnelGroup.add(box, inlet, arrow)
    }
  }, [tunnel, length])

  // Framing on request (and once on first mount).
  useEffect(() => {
    const v = view.current
    if (!v) return
    const box = new THREE.Box3()
    if (frame.target === 'tunnel' && tunnel) box.set(new THREE.Vector3(...tunnel.min), new THREE.Vector3(...tunnel.max))
    else if (v.meshes.size) box.setFromObject(v.partsGroup)
    else box.set(new THREE.Vector3(-length, -length, 0), new THREE.Vector3(length, length, length))
    const center = box.getCenter(new THREE.Vector3())
    const radius = box.getSize(new THREE.Vector3()).length() / 2
    const distance = (radius / Math.sin((v.camera.fov * DEG) / 2)) * (frame.target === 'tunnel' ? 1.25 : 1.6)
    const dir = new THREE.Vector3(-0.55, -0.75, 0.42).normalize()
    v.camera.position.copy(center).addScaledVector(dir, distance)
    v.camera.near = distance / 1000
    v.camera.far = distance * 100
    v.camera.updateProjectionMatrix()
    v.orbit.target.copy(center)
    v.orbit.update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame.nonce, frame.target])

  return <div ref={host} className="absolute inset-0" />
}
