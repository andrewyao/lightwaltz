#!/bin/sh
# Run from any directory. Use 'scene' to skip the full animation render.
# Pass a routine saved from the app to build that instead of the film's.
set -eu
usage() { echo "Usage: $0 [scene|render|encode|all] [routine.json]" >&2; exit 2; }
stage=${1:-all}
routine=
if [ -n "${2:-}" ]; then
    if [ ! -f "$2" ]; then echo "No such routine: $2" >&2; exit 1; fi
    routine="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
fi
cd "$(dirname "$0")/../.."
name=competition-waltz
out=renders/competition
if [ -n "$routine" ]; then
    name=$(basename "$routine" .json | tr -cs 'A-Za-z0-9_-' '-' | sed 's/-*$//')
    out="renders/routines/$name"
    export WALTZ_OUT="$out"
fi
scripts=scripts/competition
blend="$out/$name.blend"
case "$stage" in
    scene|all)
        node "$scripts/export.mjs" ${routine:+"$routine"}
        blender -b --factory-startup --python-exit-code 1 -P "$scripts/score.py" -P "$scripts/build.py"
        # Check a quarter of the frames in each of four processes.
        checks=
        for i in 1 2 3 4; do
            blender -b "$blend" --python-exit-code 1 -P "$scripts/verify.py" -- "$i/4" &
            checks="$checks $!"
        done
        failed=0
        for pid in $checks; do wait "$pid" || failed=1; done
        if [ "$failed" = 1 ]; then echo "The scene was saved to $blend, but failed a check." >&2; exit 1; fi
        echo "Saved $blend"
        if [ "$stage" = scene ]; then exit 0; fi
        ;;
    encode|render) ;;
    *) usage ;;
esac
frames=$(node -p 'JSON.parse(fs.readFileSync(process.argv[1])).frames.length' "$out/motion.json")
if [ "$stage" != encode ]; then
    blender -b "$blend" --python-exit-code 1 -P "$scripts/render.py" -- cycles 100 5 frames "1-$frames"
fi
i=1
while [ "$i" -le "$frames" ]; do
    f=$(printf '%s/frames/%04d.png' "$out" "$i")
    if [ ! -s "$f" ]; then echo "Missing $f" >&2; exit 1; fi
    i=$((i+1))
done
ffmpeg -hide_banner -loglevel error -nostdin -y -xerror \
    -framerate 30 -start_number 1 -i "$out/frames/%04d.png" -i "$out/waltz.wav" \
    -frames:v "$frames" -shortest -vf 'scale=out_color_matrix=bt709,format=yuv420p' \
    -c:v libx264 -preset medium -crf 16 -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
    -c:a aac -b:a 256k -movflags +faststart "$out/$name.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration \
    -of compact "$out/$name.mp4"
