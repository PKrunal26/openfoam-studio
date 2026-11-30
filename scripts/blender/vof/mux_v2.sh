#!/bin/bash
# Straight 30 fps from the rendered frames. No ffmpeg minterpolate this time:
# the in-between frames already exist, made by blending the alpha FIELDS of
# consecutive solver writes (preprocess_surface2.py), so there is nothing for
# block matching to guess at and nothing for it to ghost or drop.
set -e
cd "$(dirname "$0")"
for shot in orbit pillar; do
  ffmpeg -y -loglevel error -framerate 30 -i "../out_v2_$shot/${shot}_%04d.png" \
    -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p "v2_$shot.mp4"
  echo "v2_$shot.mp4 $(ffprobe -v error -show_entries format=duration -of csv=p=0 "v2_$shot.mp4")s"
done
printf "file 'v2_orbit.mp4'\nfile 'v2_pillar.mp4'\n" > concat_v2.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i concat_v2.txt -c copy dambreak_water_v2.mp4
ffprobe -v error -show_entries format=duration:stream=width,height,nb_frames -of default=nw=1 dambreak_water_v2.mp4
