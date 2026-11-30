#!/bin/bash
cd "$(dirname "$0")"
SUBW="windAroundBuildings  incompressibleFluid  steady, 400 iterations"
SUBH="hotRoom  fluid solver  t=400 s  108k cells  1 m2 of floor at 600 K"
blender -b --factory-startup --python blender_streamlines.py -- out/wab_lines.npz out/anim_stream/f.png --geom cases/wab/VTK/buildings/buildings_400.vtk --samples 48 --res 1280x720 --emit 1.1 --dist 1.35 --elev 20 --azim 206 --focal 48 --radius 1.2 --clipspeed 0,18 --key 26 --fill 8 --rim 18 --ramp viridis --label "|U|" --units "m/s" --sub "$SUBW" --frames 72
ffmpeg -y -framerate 24 -pattern_type glob -i "out/anim_stream/f_*.png" -c:v libx264 -pix_fmt yuv420p -crf 18 out/01_streamlines_buildon.mp4
blender -b --factory-startup --python blender_surface.py -- cases/wab/VTK/buildings/buildings_400.vtk out/anim_surf/f.png --field p --scale 50 --unit Cp --units "-" --sub "$SUBW" --clip -1,1 --samples 48 --res 1024x576 --dist 1.68 --elev 24 --azim 243 --focal 55 --key 30 --fill 11 --rim 18 --rough 0.3 --frames 48
ffmpeg -y -framerate 24 -pattern_type glob -i "out/anim_surf/f_*.png" -c:v libx264 -pix_fmt yuv420p -crf 18 out/03_surface_Cp_turntable.mp4
blender -b --factory-startup --python blender_volume.py -- out/hotroom_T_clipped.vdb out/anim_vol/f.png --up y --samples 64 --res 1024x576 --transfer 1.0 --dtransfer 1.0 --pow 3 --tau 4.5 --R 0.9 --dist 2.0 --elev 21 --azim 34 --label "T" --units "K" --fmt "{:.2f}" --sub "$SUBH" --frames 48
ffmpeg -y -framerate 24 -pattern_type glob -i "out/anim_vol/f_*.png" -c:v libx264 -pix_fmt yuv420p -crf 18 out/02_volume_T_orbit.mp4
echo ALL_ANIMS_DONE
