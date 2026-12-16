## Overview

Wind blows over open ground and reaches a group of buildings. Some of it goes over the roofs, some squeezes between the blocks and speeds up, and behind each building it leaves a slow, unsteady wake.

This is the question behind pedestrian comfort studies, pollutant dispersion and wind loads on facades. It is also the first case here whose mesh is built around real geometry rather than a box.

### What you will learn

- Meshing around a surface with snappyHexMesh instead of blockMesh alone
- Reading a 3D flow field with iso-surfaces and streamlines
- Why symmetry planes let a small site stand in for a wide one

## The physics

The site is 350 m along the wind, 280 m across and 140 m tall. With a 10 m/s wind and a 30 m building, the Reynolds number is around 2 x 10^7: fully turbulent, so the case uses steady RANS with wall functions.

The inlet wind is uniform with height. A real atmospheric boundary layer grows from zero at the ground to the free-stream speed over a few hundred metres, and that profile changes the flow near the street. Treat the uniform inlet as the main simplification of this case, not as a detail.

The sides and the top are **symmetry** planes. Air slides along them but never crosses, so the site behaves as one piece of a much wider field rather than a box with walls.

## Walk through the setup

1. **Mesh**: open **Case files → system/snappyHexMeshDict**. `refinementSurfaces` sets how finely the buildings themselves are resolved; `refinementRegions` refines the whole box over the site. The **Mesh resolution** setting drives both.
2. **Geometry**: the buildings arrive as a triangulated surface, `constant/geometry/buildings.obj`. `surfaceFeatures` finds its roof lines and corners first, so the mesher can snap cells onto them instead of rounding them off.
3. **Boundary conditions**: five patches. The buildings patch does not exist until the mesher cuts it — blockMesh only makes the box.

> Rotate with the left mouse button, pan with Shift, zoom with the wheel.

## Read the results

Open the run from the Runs list. The view starts on a horizontal **cutting plane** 10 m above the ground, with the site drawn as a transparent shell.

- Where two buildings face each other the plane shows a bright band: the wind accelerates through the gap. This is the effect pedestrian studies are usually looking for.
- Slide the cutting plane up with **Position**. By roof height the gaps have gone and the flow is much more even.
- Turn on **Iso-surfaces** and set **Levels** to about 6. Each surface joins every point moving at one speed, so the quiet wake behind each block shows as a closed pocket.
- Set **Velocity overlay** to **Streamlines** and turn on **Draw as tubes**. The tubes are seeded in a line across the inlet at 12 m, and they bend around the blocks rather than through them.
- Switch the field to **pressure**. The windward faces are high, the leeward faces low; the difference across a building is the wind load on it.

## Things to try

- Raise the **wind speed** to 25 m/s. In an incompressible steady case the velocity field barely changes shape — pressure scales with U², velocity does not change pattern. Check it: the streamlines look the same.
- Drop the **turbulence intensity** to 2 %. The wakes grow longer, because less turbulence means less mixing to refill them.
- Switch the **turbulence model** to k-omega SST. It usually predicts a longer separation behind the blocks than standard k-epsilon, which is the known weakness of k-epsilon in this kind of flow.
- Set the mesh to **Fine** and compare the wake length. If it moves, the coarse answer was mesh-limited.
