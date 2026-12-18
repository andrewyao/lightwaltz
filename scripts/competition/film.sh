#!/bin/sh
# Run from any directory. Use 'scene' to skip the full animation render.
set -eu
cd "$(dirname "$0")/../.."
out=renders/competition
scripts=scripts/competition
blend="$out/competition-waltz.blend"
case "${1:-all}" in
    scene|all)
        node "$scripts/export.mjs"
        blender -b --factory-startup --python-exit-code 1 -P "$scripts/score.py" -P "$scripts/build.py"
        blender -b "$blend" --python-exit-code 1 -P "$scripts/verify.py"
        if [ "${1:-all}" = scene ]; then exit 0; fi
        ;;
    encode|render) ;;
    *) echo "Usage: $0 [scene|render|encode|all]" >&2; exit 2 ;;
esac
if [ "${1:-all}" != encode ]; then
    blender -b "$blend" --python-exit-code 1 -P "$scripts/render.py" -- cycles 100 5 frames 1-480
fi
i=1
while [ "$i" -le 480 ]; do
    f=$(printf '%s/frames/%04d.png' "$out" "$i")
    if [ ! -s "$f" ]; then echo "Missing $f" >&2; exit 1; fi
    i=$((i+1))
done
ffmpeg -hide_banner -loglevel error -nostdin -y -xerror \
    -framerate 30 -start_number 1 -i "$out/frames/%04d.png" -i "$out/waltz.wav" \
    -t 16 -vf 'scale=out_color_matrix=bt709,format=yuv420p' \
    -c:v libx264 -preset medium -crf 16 -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
    -c:a aac -b:a 256k -movflags +faststart "$out/competition-waltz.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration \
    -of compact "$out/competition-waltz.mp4"
