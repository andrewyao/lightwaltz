# Competition waltz

This is a standalone Blender production of an original eight-bar waltz with one couple. The Dutch Open final inspired the setting. The film uses the local CC0 MakeHuman-derived portraits and hands, the Lightwaltz motion solver and an original synthesized score.

## Build

Use Node 24 or later, Blender 5.3, FFmpeg with libx264 and AAC, and ffprobe. The Python scripts use Blender's bundled NumPy. From the repository root, install the usual npm dependencies and run the build.

```sh
npm ci
sh scripts/competition/film.sh
```

Outputs go to `renders/competition/`. The editable `competition-waltz.blend` has the score packed inside. The viewing copy is `competition-waltz.mp4`, a 16-second 1920 × 1080 H.264 movie at 30 fps. The 480 PNGs need about 3 GB. Save any manual edits to a separate file before rebuilding.

| Command suffix | Effect |
| --- | --- |
| `scene` | Generate motion, geometry, score, and the Blender file. Reopen and check the animation. |
| `render` | Render the existing scene and encode with the existing WAV. |
| `encode` | Combine existing numbered PNGs and WAV. |
| `all` | Run every stage. This is the default. |

The renderer selects Metal when available. The film uses five denoised Cycles samples per pixel. The scene retains 32 samples for higher-quality individual stills. To check poses quickly on a machine with a graphics device, run the following command.

```sh
blender -b renders/competition/competition-waltz.blend --python-exit-code 1 \
  -P scripts/competition/render.py -- eevee 50 12 review 50 160:Front 205:Side 378:Overhead 479
```

The arguments after `--` select the engine, resolution percentage, sample count, output subdirectory, and one or more frames, camera views or inclusive ranges such as `361-420`. For a partial Cycles re-render use `cycles 100 5 frames 361-420` and then run the encode stage.

## Build a routine from the app

Generate or edit a routine in the app and press **Save for Blender**. The app saves it to your downloads and shows the command that builds it, such as:

```sh
sh scripts/competition/film.sh scene ~/Downloads/waltz-20261224-110500.json
```

This writes `renders/routines/<file name>/<file name>.blend` and leaves the film alone. Every other command suffix takes the file in the same way. A routine can have up to 64 bars. The score repeats its eight bars to fit, and the lights follow the couple along the walls. The saved file holds the figures rather than the movement, so building it again after a change to the solver picks up the change and replaces the `.blend`.

Don't run `web.py` on these scenes. The app's dancers take their bind pose from the film.

## Compare with real dancers

```sh
node scripts/competition/compare.mjs
```

This prints how the solver's Natural and Reverse Turns compare with dancers measured in the NDCA International Bronze Waltz demonstration, and marks anything outside their range. `reference.json` holds the ranges. They come from one panning camera, so timing, rise and side-on angles are dependable and depth is not. The clip itself isn't in the repository.

## Web assets

From the repository root, run the following command with Blender 5.3. If the scene is missing, first run `sh scripts/competition/film.sh scene`.

```sh
blender -b renders/competition/competition-waltz.blend --python-exit-code 1 -P scripts/competition/web.py
npm test
npm run build
```

This replaces `src/render/assets/leader.glb` and `follower.glb`. The script works in memory and leaves the film scene and movie intact. It merges each fitted wardrobe into one skin, applies the sleeve and trouser subdivision, adjusts the shorts for the translucent skirt and compresses the geometry with Meshopt. The viewer attaches its animated portraits to the head bones and supplies the moving fabric. No film actions, cloth bakes, cameras or hall geometry ship in the GLBs.

The opening Natural Turn defines the bind pose. Later changes to the choreography don't require a new export. Changes to the skeleton do: `build.py` repeats the spine heights, clavicle root and forefoot length from `src/motion`, and the bind test fails if they disagree. The tests refit the rig to the exported inverse binds, compare its limb lengths with the pose solver and check the hold, toe positions and cloth when seeking.

## Edit

Open the scene in the travelling camera and press Space for playback. Use rendered shading to see the parquet, lighting and vertex-painted faces. Toggle overlays to see the rigs. In Pose Mode the blue IK targets control the wrists and ankles. Each dancer has an action keyed at 30 Hz. The cloth simulation uses spring dynamics, leg guides and collision corrections baked into absolute shape keys every other frame, plus frame 480. Changes to a dancer's action do not automatically update this bake.

| Start frame | Figure |
| ---: | --- |
| 1 | Natural turn |
| 121 | Closed change (RF) |
| 181 | Reverse turn |
| 301 | Whisk |
| 361 | Chassé from promenade |
| 421 | Natural turn, steps 1 to 3 |

The export uses metres and maps Three.js coordinates to Blender as `(x, -z, y)`. One beat equals 20 frames. The camera path and score stretch to the length of a routine. The fabric clearances were tuned on this one, so look for clipping in others. The body meshes, distant spectators and fabric contacts are approximations, especially in close-up or from the review cameras.
