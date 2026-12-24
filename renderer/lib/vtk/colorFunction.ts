// Turns a colormap id into a vtk.js color function. The 3D view and the legend
// both come through here, so they cannot disagree about a color.

import vtkColorTransferFunction from '@kitware/vtk.js/Rendering/Core/ColorTransferFunction'
import vtkColorMaps from '@kitware/vtk.js/Rendering/Core/ColorTransferFunction/ColorMaps'
import { colormapBlendsInRgb, colormapPreset } from './colormaps'

type ColorFunction = ReturnType<typeof vtkColorTransferFunction.newInstance>

/** vtk.js ColorSpace.RGB */
const RGB = 0

export function applyColormap(ctf: ColorFunction, id: string, range: [number, number]): void {
  ctf.applyColorMap(vtkColorMaps.getPresetByName(colormapPreset(id)))
  // After the preset, which sets its own color space each time.
  if (colormapBlendsInRgb(id)) ctf.setColorSpace(RGB)
  ctf.setMappingRange(range[0], range[1])
  ctf.updateRange()
}

export function newColorFunction(id: string, range: [number, number]): ColorFunction {
  const ctf = vtkColorTransferFunction.newInstance()
  applyColormap(ctf, id, range)
  return ctf
}
